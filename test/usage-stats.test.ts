import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bindings } from "../src/bindings";
import type { PokerRoom } from "../src/durable-objects/poker-room";
import app from "../src/index";
import {
	countUsage,
	fillDays,
	oldestKeptDate,
	readUsage,
	usageDate,
} from "../src/usage-stats";

const testEnv = { ...env, SESSION_SECRET: "test-secret" } as Bindings;

const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

async function today() {
	const [day] = await readUsage(testEnv);
	return { rooms: day?.rooms ?? 0, reveals: day?.reveals ?? 0 };
}

async function createRoom(roomName: string, bindings = testEnv) {
	return app.request(
		"/rooms",
		{
			method: "POST",
			body: new URLSearchParams({ roomName, hostName: "Alice" }),
		},
		bindings,
	);
}

async function join(stub: DurableObjectStub<PokerRoom>, userId: string) {
	const res = await stub.fetch(
		`https://poker-room.internal/websocket?userId=${userId}&name=${userId}`,
		{ headers: { Upgrade: "websocket" } },
	);
	const ws = res.webSocket;
	if (!ws) throw new Error("expected a websocket in the response");
	ws.accept();
	return ws;
}

/** 名前の付いた部屋で、渡した人だけが投票し、2回続けて公開を押す */
async function reveal(name: string, voters: string[], spectators: string[]) {
	const stub = env.POKER_ROOM.get(env.POKER_ROOM.idFromName(name));
	await stub.fetch("https://poker-room.internal/init", {
		method: "POST",
		body: JSON.stringify({ roomName: name }),
	});
	const sockets: WebSocket[] = [];
	for (const id of voters) {
		const ws = await join(stub, id);
		ws.send(JSON.stringify({ type: "vote", value: "5" }));
		sockets.push(ws);
	}
	for (const id of spectators) {
		const ws = await join(stub, id);
		ws.send(JSON.stringify({ type: "vote", value: "5" }));
		ws.send(JSON.stringify({ type: "join", name: id, isSpectator: true }));
		sockets.push(ws);
	}
	// 別の人の接続どうしでは、届く順番が決まらない
	await settle();
	sockets[0]?.send(JSON.stringify({ type: "reveal" }));
	sockets[0]?.send(JSON.stringify({ type: "reveal" }));
	await vi.waitFor(async () => {
		const revealed = await runInDurableObject(
			stub,
			async (_, state) =>
				(await state.storage.get<{ revealed: boolean }>("room"))?.revealed,
		);
		expect(revealed).toBe(true);
	});
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("利用数", () => {
	it("部屋を作ると1つ数え、動作確認と入力の不足は数えない", async () => {
		const before = await today();
		await createRoom("release-check");
		await createRoom("");
		expect((await createRoom("見積もり会")).status).toBe(303);
		await settle();
		expect(await today()).toEqual({ ...before, rooms: before.rooms + 1 });
	});

	it("前のURLでは数えない", async () => {
		const before = await today();
		await countUsage(
			{ ...testEnv, MOVED_TO: "https://point-flush.te0.workers.dev/" },
			"reveals",
			"古い部屋",
		);
		expect(await today()).toEqual(before);
	});

	it("2人以上が投票した公開だけを、1回ずつ数える", async () => {
		const before = await today();
		await reveal("usage-solo", ["a"], []);
		await reveal("usage-spectator", ["a"], ["b"]);
		await reveal("release-check", ["a", "b"], []);
		await reveal("usage-pair", ["a", "b"], []);
		await settle();
		expect((await today()).reveals).toBe(before.reveals + 1);
	});

	it("日付と合計のほかは残さず、13か月より前を消す", async () => {
		await countUsage(testEnv, "rooms", "秘密の部屋名");
		const stub = env.POKER_ROOM.get(env.POKER_ROOM.idFromName("usage-stats"));
		const old = "2020-01-01";
		await runInDurableObject(stub, (_, state) =>
			state.storage.put(`usage:${old}`, { date: old, rooms: 1, reveals: 1 }),
		);
		await countUsage(testEnv, "rooms", "秘密の部屋名");

		const { stored, alarm } = await runInDurableObject(
			stub,
			async (_, state) => ({
				stored: [...(await state.storage.list()).entries()],
				alarm: await state.storage.getAlarm(),
			}),
		);
		const date = usageDate(Date.now());
		expect(stored).toEqual([
			[
				`usage:${date}`,
				{ date, rooms: expect.any(Number), reveals: expect.any(Number) },
			],
		]);
		expect(alarm).toBeGreaterThan(Date.now());
	});

	it("数えられなくても、例外を投げない", async () => {
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		const broken = {
			...testEnv,
			POKER_ROOM: {
				idFromName: () => {
					throw new Error("止まっている");
				},
			},
		} as unknown as Bindings;
		await countUsage(broken, "rooms", "見積もり会");
		expect(log).toHaveBeenCalledOnce();
	});
});

describe("日付", () => {
	it("日本時間の0時で日付が変わる", () => {
		expect(usageDate(Date.parse("2026-12-29T14:59:59Z"))).toBe("2026-12-29");
		expect(usageDate(Date.parse("2026-12-29T15:00:00Z"))).toBe("2026-12-30");
	});

	it("前の年の同じ月までを残す", () => {
		expect(oldestKeptDate(Date.parse("2026-12-29T00:00:00Z"))).toBe(
			"2025-11-29",
		);
	});

	it("記録のない日を0で埋め、新しい順に並べる", () => {
		const day = { date: "2026-12-27", rooms: 2, reveals: 3 };
		expect(fillDays([day], Date.parse("2026-12-29T00:00:00Z"))).toEqual([
			{ date: "2026-12-29", rooms: 0, reveals: 0 },
			{ date: "2026-12-28", rooms: 0, reveals: 0 },
			day,
		]);
		expect(fillDays([], Date.now())).toEqual([]);
	});
});

describe("GET /stats", () => {
	it.each([
		["ja", "作られた部屋"],
		["en", "Rooms created"],
	])("日ごとの表を出し、検索結果に載せない (%s)", async (lang, label) => {
		await countUsage(testEnv, "rooms", "見積もり会");
		const res = await app.request(
			"/stats",
			{ headers: { "accept-language": lang } },
			testEnv,
		);
		expect(res.status).toBe(200);
		expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
		expect(res.headers.get("set-cookie")).toBeNull();
		const body = await res.text();
		expect(body).toContain(label);
		expect(body).toContain(`<th scope="row">${usageDate(Date.now())}</th>`);
	});

	it("トップページからはリンクしない", async () => {
		const res = await app.request("/", {}, testEnv);
		expect(await res.text()).not.toContain("/stats");
	});
});
