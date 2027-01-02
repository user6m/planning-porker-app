import { Hono } from "hono";
import type { Bindings } from "./bindings";
import { isLocale, messagesFor } from "./i18n";
import { persistLocale, resolveLocale, safeReturnPath } from "./locale";
import { getRecentRooms, rememberRoom } from "./recent-rooms";
import { generateRoomName } from "./room-name";
import { getOrCreateSession, persistSession, renameSession } from "./session";
import { readUsage } from "./usage-stats";
import { renderHome, renderRoom, renderStats } from "./views";

export { PokerRoom } from "./durable-objects/poker-room";

const ROOM_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 紛らわしい文字(I/O/0/1)を除外

function generateRoomId(length = 8): string {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	return Array.from(
		bytes,
		(b) => ROOM_ID_ALPHABET[b % ROOM_ID_ALPHABET.length],
	).join("");
}

function normalizeRoomId(input: string): string {
	return input.trim().toUpperCase().slice(0, 16);
}

const PRODUCTION_HOST = "point-flush.te0.workers.dev";
/** 前の公開URL (wrangler.jsonc の env.previous)。閉じるときに、使っている処理ごと消す */
const PREVIOUS_URL = "https://planning-porker-app.te0.workers.dev/";

const app = new Hono<{ Bindings: Bindings }>();

function isDemo(env: Bindings): boolean {
	return env.APP_ENV === "demo";
}

// デモ環境は承認前のコードが動くので、部屋は招待された人だけのものなので、検索結果に載せない。
// 利用数は運営のためのもので、アプリを探している人の役に立たない
app.use(async (c, next) => {
	await next();
	const isHidden = c.req.path.startsWith("/rooms/") || c.req.path === "/stats";
	if ((isDemo(c.env) || isHidden) && c.res.status !== 101) {
		c.res.headers.set("X-Robots-Tag", "noindex");
	}
});

// 表示言語の切り替え。選んだ言語を Cookie に記録し、元のページへ戻す
app.get("/lang/:locale", (c) => {
	const locale = c.req.param("locale");
	if (isLocale(locale)) persistLocale(c, locale);
	return c.redirect(safeReturnPath(c.req.query("to")), 303);
});

app.get("/", async (c) => {
	// 前の公開URLでは、部屋だけを使い続けられるようにする。取り消せるように恒久的な転送にはしない
	if (c.env.MOVED_TO) return c.redirect(c.env.MOVED_TO, 302);

	const locale = resolveLocale(c);
	const session = await getOrCreateSession(c, locale);
	return c.html(
		renderHome(
			locale,
			isDemo(c.env),
			new URL(c.req.url).origin,
			session,
			getRecentRooms(c),
			generateRoomName(locale),
		),
	);
});

app.post("/rooms", async (c) => {
	// 開いたままだった前のトップページから送られてくる。前のURLに新しい部屋を増やさない
	if (c.env.MOVED_TO) return c.redirect(c.env.MOVED_TO, 303);

	const body = await c.req.parseBody();
	const roomName = String(body.roomName ?? "").trim();
	const hostName = String(body.hostName ?? "").trim();

	const locale = resolveLocale(c);
	const session = await getOrCreateSession(c, locale);
	if (!roomName || !hostName) {
		return c.html(
			// 入力済みの部屋名は残し、空のときだけ新しい既定値を入れ直す
			renderHome(
				locale,
				isDemo(c.env),
				new URL(c.req.url).origin,
				session,
				getRecentRooms(c),
				roomName || generateRoomName(locale),
				messagesFor(locale).home.missingFields,
			),
			400,
		);
	}
	if (hostName !== session.name) {
		await persistSession(c, { ...session, name: hostName.slice(0, 40) });
	}

	const roomId = generateRoomId();
	const stub = c.env.POKER_ROOM.get(c.env.POKER_ROOM.idFromName(roomId));
	await stub.fetch("https://poker-room.internal/init", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ roomName }),
	});

	return c.redirect(`/rooms/${roomId}`, 303);
});

// 部屋の中で変えた表示名を覚える。WebSocket の応答では Cookie を書き換えられないので、別に受け取る
app.post("/session/name", async (c) => {
	const body: unknown = await c.req.json().catch(() => null);
	const input = (body as { name?: unknown } | null)?.name;
	const name = typeof input === "string" ? input.trim().slice(0, 40) : "";
	if (!name) return c.body(null, 400);
	return c.body(null, (await renameSession(c, name)) ? 204 : 401);
});

// 日ごとの利用数。合計だけなので認証は付けず、アプリのどこからもリンクしない
app.get("/stats", async (c) => {
	const locale = resolveLocale(c);
	return c.html(
		renderStats(
			locale,
			isDemo(c.env),
			new URL(c.req.url).origin,
			await readUsage(c.env),
		),
	);
});

app.get("/rooms/join", async (c) => {
	const roomId = normalizeRoomId(c.req.query("roomId") ?? "");
	if (!roomId) return c.redirect("/", 303);

	// 前の公開URLで作った部屋のコードも、ここに入力される。黙って空の部屋を開かず、部屋のある前のURLへ送る
	if (new URL(c.req.url).host === PRODUCTION_HOST) {
		const stub = c.env.POKER_ROOM.get(c.env.POKER_ROOM.idFromName(roomId));
		const info = await stub.fetch("https://poker-room.internal/info");
		const { exists } = await info.json<{ exists: boolean }>();
		if (!exists) {
			const path = `/rooms/${encodeURIComponent(roomId)}`;
			return c.redirect(new URL(path, PREVIOUS_URL).href, 303);
		}
	}
	return c.redirect(`/rooms/${roomId}`, 303);
});

app.get("/rooms/:id", async (c) => {
	const roomId = normalizeRoomId(c.req.param("id"));
	const locale = resolveLocale(c);
	const session = await getOrCreateSession(c, locale);

	const stub = c.env.POKER_ROOM.get(c.env.POKER_ROOM.idFromName(roomId));
	const info = await stub.fetch("https://poker-room.internal/info");
	const { roomName, exists } = await info.json<{
		roomName: string;
		exists: boolean;
	}>();
	// 部屋コードの打ち間違いなどで、いずれ閉じる前のURLに新しい部屋を増やさない
	if (c.env.MOVED_TO && !exists) {
		const path = `/rooms/${encodeURIComponent(roomId)}`;
		return c.redirect(new URL(path, c.env.MOVED_TO).href, 303);
	}
	rememberRoom(c, { id: roomId, name: roomName });

	return c.html(
		renderRoom(
			locale,
			isDemo(c.env),
			new URL(c.req.url).origin,
			roomId,
			session,
		),
	);
});

app.get("/rooms/:id/ws", async (c) => {
	if (c.req.header("Upgrade") !== "websocket") {
		return c.text("Expected a WebSocket upgrade request", 426);
	}

	const roomId = normalizeRoomId(c.req.param("id"));
	const session = await getOrCreateSession(c, resolveLocale(c));

	const stub = c.env.POKER_ROOM.get(c.env.POKER_ROOM.idFromName(roomId));
	const url = new URL("https://poker-room.internal/websocket");
	url.searchParams.set("userId", session.userId);
	url.searchParams.set("name", session.name);

	// 元のリクエスト(WebSocketアップグレード用の内部情報を持つ)をベースに、
	// DurableObject向けのURL(userId/nameを付与)だけ差し替えて転送する
	return stub.fetch(new Request(url, c.req.raw));
});

export default app;
