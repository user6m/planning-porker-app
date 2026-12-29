import { env } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import pkg from "../package.json";
import type { Bindings } from "../src/bindings";
import app from "../src/index";

// GET /rooms/:id は部屋名を取りに Durable Object へ問い合わせるので、実際の Bindings を渡す
const testEnv = { ...env, SESSION_SECRET: "test-secret" } as Bindings;

function recentCookie(
	rooms: { id: string; name: string; visitedAt: number }[],
) {
	return `pp_recent=${encodeURIComponent(JSON.stringify(rooms))}`;
}

/** 決まったコードの部屋を用意する */
function openRoom(id: string, bindings = testEnv) {
	return app.request(
		"/rooms/open",
		{ method: "POST", body: new URLSearchParams({ roomId: id }) },
		bindings,
	);
}

describe("GET /", () => {
	it("トップページを hono/jsx でレンダリングする", async () => {
		const res = await app.request("/", {}, testEnv);
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toMatch(/text\/html/);

		const body = await res.text();
		expect(body.startsWith("<!doctype html>")).toBe(true);
		expect(body).toContain('<html lang="ja">');
		expect(body).toContain('class="page page-home"');
		expect(body).toContain("<title>みつもりフラッシュ</title>");
		expect(body).toContain('<h1 class="app-name">みつもりフラッシュ</h1>');
		// FOUC 防止のインラインスクリプトがエスケープされずに埋め込まれている
		expect(body).toContain('localStorage.getItem("pp-theme")');
		expect(body).toContain('id="theme-menu-root"');
		expect(body).toContain('href="/favicon.ico" sizes="32x32"');
		expect(body).toContain('href="/favicon.svg" type="image/svg+xml"');
		expect(body).toContain('rel="apple-touch-icon"');
		// 言語メニューのボタンは今の言語を示し、選択肢には両方の言語が並ぶ (戻り先は今のページ)
		expect(body).toContain('aria-label="表示言語: 日本語"');
		expect(body).toMatch(/href="\/lang\/ja\?to=%2F"[^>]*aria-current="true"/);
		expect(body).toContain('href="/lang/en?to=%2F"');
		expect(body).toContain(">English</a>");
		expect(body).toContain(
			`<footer class="app-footer">v${pkg.version}</footer>`,
		);
		expect(body).toContain(
			'<script type="module" src="/corner-controls.js"></script>',
		);
		expect(body).not.toContain('class="error"');
		expect(body).toMatch(/name="hostName" value="\p{Emoji} [ァ-ー]+\d{2}"/u);
		// 部屋名も手入力せずに済むよう、ランダムな既定値が入っている
		expect(body).toMatch(/name="roomName" value="[^"]+の動物園"/);
	});
});

describe("トップページの説明", () => {
	it.each([
		[
			"ja",
			[/全員のカードを一斉に開いて/, /割れたら、誰から話を聞くか/, /登録不要/],
		],
		["en", [/Reveal everyone&#39;s cards at once/, /who to ask/, /No sign-up/]],
	] as const)(
		"このアプリで分かることと、登録不要を伝える (%s)",
		async (lang, parts) => {
			const res = await app.request(
				"/",
				{ headers: { "accept-language": lang } },
				testEnv,
			);
			const lead = (await res.text()).match(/<p class="lead">([^<]*)</)?.[1];
			for (const part of parts) expect(lead).toMatch(part);
		},
	);
});

describe("前の公開URL", () => {
	const movedTo = "https://point-flush.te0.workers.dev/";
	const previousEnv = { ...testEnv, MOVED_TO: movedTo } as Bindings;

	it("トップページだけを新しいURLへ転送し、部屋はそのまま開ける", async () => {
		const home = await app.request("/", {}, previousEnv);
		expect(home.status).toBe(302);
		expect(home.headers.get("location")).toBe(movedTo);

		const created = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "前の部屋", hostName: "x" }),
			},
			testEnv,
		);
		const path = created.headers.get("location") ?? "";
		const room = await app.request(path, {}, previousEnv);
		expect(room.status).toBe(200);
		expect(await room.text()).toContain('class="page page-room"');
	});

	it("前のURLにも無い部屋は、新しいURLへ戻し、見つからないと知らせる", async () => {
		const res = await app.request("/rooms/OLDROOM2", {}, previousEnv);
		expect(res.headers.get("location")).toBe(`${movedTo}rooms/OLDROOM2`);

		const returned = await app.request("/rooms/OLDROOM2", {}, testEnv);
		expect(returned.status).toBe(404);
	});

	it("新しい部屋は作らせず、新しいURLへ送る", async () => {
		const res = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "部屋", hostName: "x" }),
			},
			previousEnv,
		);
		expect(res.status).toBe(303);
		expect(res.headers.get("location")).toBe(movedTo);
	});

	it("新しいURLに無い部屋コードは、前のURLの同じ部屋へ送る", async () => {
		const unknown = await app.request(
			`${movedTo}rooms/join?roomId=oldroom3`,
			{},
			testEnv,
		);
		expect(unknown.headers.get("location")).toBe(
			"https://planning-porker-app.te0.workers.dev/rooms/OLDROOM3",
		);

		const created = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "新しい部屋", hostName: "x" }),
			},
			testEnv,
		);
		const path = created.headers.get("location") ?? "";
		const known = await app.request(
			`${movedTo}rooms/join?roomId=${path.replace("/rooms/", "")}`,
			{},
			testEnv,
		);
		expect(known.headers.get("location")).toBe(path);
	});

	it("デモや手元の環境では、ほかのURLへ送らない", async () => {
		const res = await app.request(
			"http://localhost:8787/rooms/join?roomId=OLDROOM4",
			{},
			testEnv,
		);
		expect(res.headers.get("location")).toBe("/rooms/OLDROOM4");
	});
});

describe("デモ環境の表示", () => {
	const demoEnv = { ...testEnv, APP_ENV: "demo" } as Bindings;

	it("デモではバージョン付きの表示を出し、検索結果に載せない", async () => {
		await openRoom("DEMOTEST");
		for (const path of ["/", "/rooms/DEMOTEST"]) {
			const res = await app.request(path, {}, demoEnv);
			expect(res.headers.get("x-robots-tag")).toBe("noindex");
			const body = await res.text();
			expect(body).toContain(
				`<p class="demo-badge">デモ版 v${pkg.version}</p>`,
			);
			expect(body).toContain("実名や社外秘の情報は入力しないでください");
		}
	});

	it("本番ではどちらも出さない", async () => {
		const res = await app.request("/", {}, testEnv);
		expect(res.headers.get("x-robots-tag")).toBeNull();
		expect(await res.text()).not.toContain("demo-badge");
	});
});

describe("リンクを貼ったときの見え方", () => {
	const preview = async (path: string) => {
		const res = await app.request(`https://example.com${path}`, {}, testEnv);
		const head = (await res.text()).split("</head>")[0] ?? "";
		const content = (name: string) =>
			head.match(
				new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`),
			)?.[1];
		return { res, content };
	};

	it("部屋は、用途と登録不要を日英で伝える", async () => {
		const { content } = await preview("/rooms/PREVIEW1");
		expect(content("og:title")).toMatch(
			/チーム見積もりの招待.*Estimate with your team/,
		);
		expect(content("og:description")).toMatch(
			/^登録不要 \/ Estimate with no sign-up/,
		);
		expect(content("description")).toBe(content("og:description"));
	});

	it("トップは、部屋とは違う紹介文にする", async () => {
		const home = (await preview("/")).content;
		const room = (await preview("/rooms/PREVIEW1")).content;
		expect(home("og:title")).toBe("みつもりフラッシュ / Point Flush");
		expect(home("og:description")).toMatch(
			/^登録不要 \/ Estimate with no sign-up/,
		);
		expect(home("og:description")).not.toBe(room("og:description"));
	});

	it("部屋の名前、コード、参加者の名前を入れない", async () => {
		const created = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({
					roomName: "社外秘の見積もり",
					hostName: "山田",
				}),
			},
			testEnv,
		);
		const path = created.headers.get("location") ?? "";
		const cookie = created.headers.getSetCookie().join("; ");
		const res = await app.request(path, { headers: { cookie } }, testEnv);
		const metas = (await res.text()).match(/<meta [^>]*>/g)?.join("") ?? "";
		expect(metas).toContain("og:title");
		expect(metas).toContain('property="og:site_name"');
		for (const secret of ["社外秘", "山田", path.split("/").pop() ?? ""]) {
			expect(metas).not.toContain(secret);
		}
	});

	it("画像は、開いているサイト自身のURLにする", async () => {
		for (const path of ["/", "/rooms/PREVIEW1"]) {
			expect((await preview(path)).content("og:image")).toBe(
				"https://example.com/link-preview.png",
			);
		}
	});

	it("本番でも、部屋だけを検索結果に載せない", async () => {
		const robots = async (path: string) =>
			(await preview(path)).res.headers.get("x-robots-tag");
		expect(await robots("/rooms/PREVIEW1")).toBe("noindex");
		expect(await robots("/")).toBeNull();
	});
});

describe("POST /rooms のバリデーション", () => {
	it("入力が不足していればエラー付きでトップページを 400 で返す", async () => {
		const res = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "", hostName: "x" }),
			},
			testEnv,
		);
		expect(res.status).toBe(400);
		const body = await res.text();
		expect(body).toContain(
			'<p class="error">部屋の名前と表示名を入力してください</p>',
		);
		// 部屋名が空だったので、既定値を入れ直した状態で返す
		expect(body).toMatch(/name="roomName" value="[^"]+の動物園"/);
	});

	it("エラー時も入力済みの部屋名は残す", async () => {
		const res = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "スプリント12", hostName: "" }),
			},
			testEnv,
		);
		expect(res.status).toBe(400);
		expect(await res.text()).toContain('name="roomName" value="スプリント12"');
	});
});

describe("GET /rooms/:id", () => {
	it("クライアントがマウントする空の <main> と data 属性を出力する", async () => {
		await openRoom("AB12CD34");
		const res = await app.request("/rooms/ab12cd34", {}, testEnv);
		expect(res.status).toBe(200);

		const body = await res.text();
		expect(body).toContain("<title>部屋 AB12CD34 - みつもりフラッシュ</title>");
		expect(body).toContain(
			'class="page page-room" data-room-id="AB12CD34" data-user-id="',
		);
		expect(body).toMatch(/data-user-name="\p{Emoji} [ァ-ー]+\d{2}"/u);
		expect(body).toContain('<script type="module" src="/app.js"></script>');
	});

	it("ユーザー由来の値を HTML エスケープする", async () => {
		const { renderRoom } = await import("../src/views");
		const html = String(
			await renderRoom("ja", false, "https://example.com", "AB12CD34", {
				userId: "u1",
				name: "<b>x</b>",
			}),
		);
		expect(html).toContain('data-user-name="&lt;b&gt;x&lt;/b&gt;"');
		expect(html).not.toContain("<b>x</b>");
	});
});

describe("部屋が見つからないとき", () => {
	const join = (input: string, base = "http://localhost:8787") =>
		app.request(
			`${base}/rooms/join?roomId=${encodeURIComponent(input)}`,
			{},
			testEnv,
		);
	const failingEnv = {
		...testEnv,
		POKER_ROOM: {
			idFromName: () => "id",
			get: () => ({ fetch: () => Promise.reject(new Error("down")) }),
		},
	} as unknown as Bindings;

	it.each([
		["ja", "部屋が見つかりません"],
		["en", "No room found for"],
	])("入らずに知らせ、入れたコードを欄に残す (%s)", async (lang, text) => {
		const res = await app.request(
			"/rooms/zzzz9999",
			{ headers: { "accept-language": lang } },
			testEnv,
		);
		expect(res.status).toBe(404);
		expect(res.headers.get("set-cookie")).not.toContain("pp_recent");
		const body = await res.text();
		expect(body).not.toContain("page-room");
		const input = body.match(/<input[^>]*name="roomId"[^>]*>/)?.[0] ?? "";
		expect(input).toContain('value="ZZZZ9999"');
		expect(input).toContain("autofocus");
		const describedBy = input.match(/aria-describedby="([^" ]+)/)?.[1];
		const notice = body.split(`id="${describedBy}"`)[1]?.split("</h1>")[0];
		expect(notice).toContain(text);
		expect(notice).toContain("ZZZZ9999");
		expect(body).toContain('formaction="/rooms/open"');
	});

	it("同じコードで新しい部屋を開け、その後は知らせを出さない", async () => {
		const opened = await openRoom("OPEN2345");
		expect(opened.status).toBe(303);
		expect(opened.headers.get("location")).toBe("/rooms/OPEN2345");
		const room = await app.request("/rooms/OPEN2345", {}, testEnv);
		expect(room.status).toBe(200);
	});

	it("先にほかの人が開いていれば、その部屋の名前を変えずに入る", async () => {
		const stub = env.POKER_ROOM.get(env.POKER_ROOM.idFromName("SHARED23"));
		await stub.fetch("https://x/init", {
			method: "POST",
			body: JSON.stringify({ roomName: "先に開いた部屋" }),
		});
		const opened = await openRoom("shared23");
		expect(opened.headers.get("location")).toBe("/rooms/SHARED23");
		const info = await stub.fetch("https://x/info");
		expect(await info.json()).toMatchObject({ roomName: "先に開いた部屋" });
	});

	it("名前がなく、誰もいなくなった部屋にも入れる", async () => {
		const stub = env.POKER_ROOM.get(env.POKER_ROOM.idFromName("NONAME22"));
		const res = await stub.fetch("https://x/websocket?userId=u1&name=A", {
			headers: { Upgrade: "websocket" },
		});
		res.webSocket?.accept();
		res.webSocket?.close();
		await vi.waitFor(async () => {
			const info = await stub.fetch("https://x/info");
			expect(await info.json()).toMatchObject({ exists: false, opened: true });
		});
		const room = await app.request("/rooms/NONAME22", {}, testEnv);
		expect(room.status).toBe(200);
		// 前のURLに同じコードの部屋があるかもしれないので、コードを入れたときは今までどおり先に送る
		const joined = await join(
			"NONAME22",
			"https://point-flush.te0.workers.dev",
		);
		expect(joined.headers.get("location")).toBe(
			"https://planning-porker-app.te0.workers.dev/rooms/NONAME22",
		);
	});

	it("確認に失敗したら、知らせを出さずに入室を続ける", async () => {
		const room = await app.request("/rooms/ZZZZ9999", {}, failingEnv);
		expect(room.status).toBe(200);
		const joined = await app.request(
			"https://point-flush.te0.workers.dev/rooms/join?roomId=ZZZZ9999",
			{},
			failingEnv,
		);
		expect(joined.headers.get("location")).toBe("/rooms/ZZZZ9999");
	});

	it.each([
		"https://point-flush.te0.workers.dev/rooms/LINK2345",
		"https://planning-porker-app.te0.workers.dev/rooms/LINK2345",
		" point-flush.te0.workers.dev/rooms/link2345/?x=1#top ",
		"https://point-flush.te0.workers.dev/rooms/LINK2345 に来てください",
		"link2345",
	])("部屋コードの欄に %j を入れても、その部屋へ進む", async (input) => {
		const res = await join(input);
		expect(res.headers.get("location")).toBe("/rooms/LINK2345");
	});

	it.each(["見積もり会議23", "X/Y?Z", "50%41"])(
		"部屋のURLを貼ると、コード %j の部屋へ進む",
		async (code) => {
			const opened = await openRoom(code);
			const path = opened.headers.get("location") ?? "";
			const res = await join(`https://point-flush.te0.workers.dev${path}`);
			expect(res.headers.get("location")).toBe(path);
		},
	);

	it("壊れたリンクを貼っても、エラーのページにしない", async () => {
		const res = await join("https://point-flush.te0.workers.dev/rooms/%E4%B");
		expect(res.headers.get("location")).toBe("/rooms/%25E4%25B");
	});

	it("公開の切り替え中に、部屋の側だけが前の版でも、知らせを出さない", async () => {
		const oldInfo = { roomName: "既存", exists: true };
		const res = await app.request("/rooms/OLDINFO2", {}, {
			...testEnv,
			POKER_ROOM: {
				idFromName: () => "id",
				get: () => ({ fetch: async () => Response.json(oldInfo) }),
			},
		} as unknown as Bindings);
		expect(res.status).toBe(200);
	});

	it("部屋の名前ではない文字も、エラーのページにせずに知らせる", async () => {
		const res = await join("a/b?c");
		const path = res.headers.get("location") ?? "";
		expect(path).toBe("/rooms/A%2FB%3FC");
		const page = await app.request(path, {}, testEnv);
		expect(page.status).toBe(404);
		expect(await page.text()).toContain('value="A/B?C"');
	});

	it("長い絵文字の並びも、途中で切ってエラーにしない", async () => {
		const res = await join(`a${"🐶".repeat(20)}`);
		expect(res.status).toBe(303);
	});

	it("前のURLでは、新しい部屋を開かせない", async () => {
		const moved = "https://point-flush.te0.workers.dev/";
		const res = await openRoom("ZZZZ9999", {
			...testEnv,
			MOVED_TO: moved,
		} as Bindings);
		expect(res.headers.get("location")).toBe(`${moved}rooms/ZZZZ9999`);
	});
});

describe("表示言語", () => {
	const en = { "accept-language": "en-US,en;q=0.9" };

	it("Accept-Language が英語ならトップページを英語で返す", async () => {
		const res = await app.request("/", { headers: en }, testEnv);
		const body = await res.text();
		expect(body).toContain('<html lang="en">');
		expect(body).toContain("<title>Point Flush</title>");
		expect(body).toContain("<h2>Create a new room</h2>");
		expect(body).toContain("<h2>Join a room</h2>");
		expect(body).toMatch(/name="hostName" value="\p{Emoji} [A-Z][a-z]+\d{2}"/u);
		expect(body).toMatch(/name="roomName" value="[^"]+ Zoo"/);
		expect(body).toContain('aria-label="Language: English"');
		expect(body).toMatch(/href="\/lang\/en\?to=%2F"[^>]*aria-current="true"/);
		expect(body).toContain('href="/lang/ja?to=%2F"');
		expect(body).toContain(">日本語</a>");
	});

	it("対応していない言語の Accept-Language は既定 (日本語) で返す", async () => {
		const res = await app.request(
			"/",
			{ headers: { "accept-language": "fr-FR,fr;q=0.9" } },
			testEnv,
		);
		expect(await res.text()).toContain('<html lang="ja">');
	});

	it("ルーム画面のタイトルと切り替えリンクも英語になる", async () => {
		await openRoom("AB12CD34");
		const res = await app.request("/rooms/ab12cd34", { headers: en }, testEnv);
		const body = await res.text();
		expect(body).toContain("<title>Room AB12CD34 - Point Flush</title>");
		expect(body).toContain('href="/lang/ja?to=%2Frooms%2FAB12CD34"');
	});

	it("英語で作成に失敗したときのエラーも英語で返す", async () => {
		const res = await app.request(
			"/rooms",
			{
				method: "POST",
				headers: en,
				body: new URLSearchParams({ roomName: "", hostName: "x" }),
			},
			testEnv,
		);
		expect(res.status).toBe(400);
		expect(await res.text()).toContain(
			'<p class="error">Enter a room name and your display name</p>',
		);
	});

	it("GET /lang/:locale は Cookie に記録して元のページへ戻す", async () => {
		const res = await app.request(
			"/lang/en?to=%2Frooms%2FAB12CD34",
			{},
			testEnv,
		);
		expect(res.status).toBe(303);
		expect(res.headers.get("location")).toBe("/rooms/AB12CD34");
		expect(res.headers.get("set-cookie")).toMatch(/pp_lang=en/);
	});

	it("Cookie の言語は Accept-Language より優先される", async () => {
		const res = await app.request(
			"/",
			{ headers: { ...en, cookie: "pp_lang=ja" } },
			testEnv,
		);
		expect(await res.text()).toContain('<html lang="ja">');
	});

	it.each([
		"//evil.example",
		"/\\evil.example",
		"///evil.example",
		"//self.invalid",
		"/\t/evil.example",
		"/\n/evil.example",
		"/\r\\evil.example",
		"\t//evil.example",
		"https://evil.example",
		"/rooms/AB12CD34\r\nx: y",
	])("サイト内のパスと言い切れない戻り先 %j は、トップへ戻す", async (to) => {
		const res = await app.request(
			`/lang/en?to=${encodeURIComponent(to)}`,
			{},
			testEnv,
		);
		expect(res.headers.get("location")).toBe("/");
	});

	it.each(["/", "/?error=1#top", "/rooms/AB12CD34?name=%E8%8A%B1&x=%2F%2Fy"])(
		"サイト内の戻り先 %j は、そのまま使う",
		async (to) => {
			const res = await app.request(
				`/lang/en?to=${encodeURIComponent(to)}`,
				{},
				testEnv,
			);
			expect(res.headers.get("location")).toBe(to);
		},
	);

	it("未対応の言語コードや外部URLへの戻り先は無視する", async () => {
		const res = await app.request(
			"/lang/fr?to=https%3A%2F%2Fevil.example",
			{},
			testEnv,
		);
		expect(res.status).toBe(303);
		expect(res.headers.get("location")).toBe("/");
		expect(res.headers.get("set-cookie")).toBeNull();

		const openRedirect = await app.request(
			"/lang/en?to=%2F%2Fevil.example",
			{},
			testEnv,
		);
		expect(openRedirect.headers.get("location")).toBe("/");
	});
});

describe("最近開いた部屋", () => {
	const DAY_MS = 24 * 60 * 60 * 1000;

	it("部屋を開くと部屋名つきで Cookie に記録する", async () => {
		const created = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "スプリント12", hostName: "x" }),
			},
			testEnv,
		);
		const location = created.headers.get("location") ?? "";
		const roomId = location.split("/").pop();

		const res = await app.request(location, {}, testEnv);
		const cookie = res.headers.get("set-cookie") ?? "";
		const value = /pp_recent=([^;]+)/.exec(cookie)?.[1] ?? "";
		const rooms = JSON.parse(decodeURIComponent(value));
		expect(rooms).toHaveLength(1);
		expect(rooms[0]).toMatchObject({ id: roomId, name: "スプリント12" });
	});

	it("同じ部屋は先頭にまとめ、既存の履歴を後ろに残す", async () => {
		await openRoom("BBBB2222");
		const now = Date.now();
		const res = await app.request(
			"/rooms/bbbb2222",
			{
				headers: {
					cookie: recentCookie([
						{ id: "AAAA1111", name: "A", visitedAt: now - 1000 },
						{ id: "BBBB2222", name: "", visitedAt: now - 2000 },
					]),
				},
			},
			testEnv,
		);
		const value = /pp_recent=([^;]+)/.exec(
			res.headers.get("set-cookie") ?? "",
		)?.[1];
		const rooms = JSON.parse(decodeURIComponent(value ?? ""));
		expect(rooms.map((r: { id: string }) => r.id)).toEqual([
			"BBBB2222",
			"AAAA1111",
		]);
	});

	it("トップページに期限内の部屋だけをリンクで表示する", async () => {
		const now = Date.now();
		const res = await app.request(
			"/",
			{
				headers: {
					cookie: recentCookie([
						{ id: "AAAA1111", name: "<b>見積もり</b>", visitedAt: now },
						{ id: "BBBB2222", name: "", visitedAt: now - DAY_MS },
						{ id: "CCCC3333", name: "古い部屋", visitedAt: now - 15 * DAY_MS },
					]),
				},
			},
			testEnv,
		);
		const body = await res.text();
		expect(body).toContain("<h2>最近開いた部屋</h2>");
		expect(body).toContain('href="/rooms/AAAA1111"');
		expect(body).toContain("&lt;b&gt;見積もり&lt;/b&gt;");
		// 名前の無い部屋はルーム画面と同じ既定の名前で出す
		expect(body).toContain("部屋 BBBB2222");
		expect(body).not.toContain("CCCC3333");
	});

	it("履歴が無い/壊れているときはセクションを出さない", async () => {
		for (const cookie of ["", "pp_recent=not-json", "pp_recent=%7B%7D"]) {
			const res = await app.request("/", { headers: { cookie } }, testEnv);
			expect(await res.text()).not.toContain("最近開いた部屋");
		}
	});
});
