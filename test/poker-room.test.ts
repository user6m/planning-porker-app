import {
	env,
	runDurableObjectAlarm,
	runInDurableObject,
} from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { type PokerRoom, ROOM_TTL_MS } from "../src/durable-objects/poker-room";

function getStub(name: string) {
	const id = env.POKER_ROOM.idFromName(name);
	return env.POKER_ROOM.get(id);
}

async function initRoom(name: string, roomName: string) {
	const stub = getStub(name);
	await stub.fetch("https://poker-room.internal/init", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ roomName }),
	});
	return stub;
}

async function connect(
	stub: DurableObjectStub<PokerRoom>,
	userId: string,
	name: string,
) {
	const url = `https://poker-room.internal/websocket?userId=${userId}&name=${encodeURIComponent(name)}`;
	const response = await stub.fetch(url, { headers: { Upgrade: "websocket" } });
	const ws = response.webSocket;
	if (!ws) throw new Error("expected a websocket in the response");
	ws.accept();
	return ws;
}

function nextMessage(ws: WebSocket): Promise<unknown> {
	return new Promise((resolve) => {
		ws.addEventListener(
			"message",
			(event: MessageEvent) => {
				resolve(JSON.parse(event.data as string));
			},
			{ once: true },
		);
	});
}

describe("PokerRoom", () => {
	it("initializes the room name only once", async () => {
		const stub = await initRoom("room-init", "スプリント1");
		const res = await stub.fetch("https://poker-room.internal/init", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ roomName: "変更後" }),
		});
		const body = await res.json<{ roomName: string }>();
		expect(body.roomName).toBe("スプリント1");
	});

	it("returns the room name from GET /info without changing it", async () => {
		const stub = await initRoom("room-info", "スプリント2");
		const res = await stub.fetch("https://poker-room.internal/info");
		expect(await res.json()).toEqual({ roomName: "スプリント2", exists: true });

		const empty = await getStub("room-info-empty").fetch(
			"https://poker-room.internal/info",
		);
		expect(await empty.json()).toEqual({ roomName: "", exists: false });
	});

	it("keeps rooms independent even when they share an isolate", async () => {
		// 初期状態をモジュールスコープのオブジェクトで共有していると、
		// 先に作った部屋の名前や参加者が、後から作った別の部屋に混ざってしまう
		await initRoom("room-isolation-a", "部屋A");
		const stubB = await initRoom("room-isolation-b", "部屋B");

		const res = await stubB.fetch("https://poker-room.internal/init", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({}),
		});
		expect((await res.json<{ roomName: string }>()).roomName).toBe("部屋B");
	});

	it("reports errors as a code so the client can localize them", async () => {
		const stub = await initRoom("room-error", "エラー確認");
		const alice = await connect(stub, "alice", "Alice");
		await nextMessage(alice); // 参加直後の state

		const errorPromise = nextMessage(alice);
		alice.send(JSON.stringify({ type: "vote", value: "999" }));
		expect(await errorPromise).toEqual({
			type: "error",
			code: "invalid_card",
		});
	});

	it("broadcasts state when a participant joins and votes", async () => {
		const stub = await initRoom("room-vote", "見積もり会");
		const alice = await connect(stub, "alice", "Alice");
		await nextMessage(alice); // 参加直後の state

		const votePromise = nextMessage(alice);
		alice.send(JSON.stringify({ type: "vote", value: "5" }));
		const message = (await votePromise) as {
			type: string;
			state: {
				participants: Array<{ hasVoted: boolean; vote: string | null }>;
			};
		};

		expect(message.type).toBe("state");
		expect(message.state.participants).toHaveLength(1);
		expect(message.state.participants[0]?.hasVoted).toBe(true);
		// 公開前は値そのものは見えない
		expect(message.state.participants[0]?.vote).toBeNull();
	});

	it("reveals votes only after a reveal message, and clears them on reset", async () => {
		const stub = await initRoom("room-reveal", "見積もり会2");
		const alice = await connect(stub, "alice", "Alice");
		await nextMessage(alice);

		let pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "vote", value: "8" }));
		await pending;

		pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "reveal" }));
		const revealed = (await pending) as {
			state: {
				revealed: boolean;
				participants: Array<{ vote: string | null; hasVoted: boolean }>;
			};
		};
		expect(revealed.state.revealed).toBe(true);
		expect(revealed.state.participants[0]?.vote).toBe("8");

		pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "reset" }));
		const reset = (await pending) as {
			state: {
				revealed: boolean;
				participants: Array<{ vote: string | null; hasVoted: boolean }>;
			};
		};
		expect(reset.state.revealed).toBe(false);
		expect(reset.state.participants[0]?.hasVoted).toBe(false);
	});

	it("tells each participant only their own vote before the reveal", async () => {
		const stub = await initRoom("room-my-vote", "自分の票");
		const alice = await connect(stub, "alice", "Alice");
		await nextMessage(alice);
		const bob = await connect(stub, "bob", "Bob");
		await nextMessage(bob);

		const pending = [nextMessage(alice), nextMessage(bob)];
		alice.send(JSON.stringify({ type: "vote", value: "8" }));
		const [toAlice, toBob] = await Promise.all(pending);
		expect(toAlice).toMatchObject({ myVote: "8" });
		expect(toBob).toMatchObject({ myVote: null });
		expect(JSON.stringify(toBob)).not.toContain('"8"');
	});

	it("ignores a vote for a round that was already reset", async () => {
		const stub = await initRoom("room-round", "回の番号");
		const alice = await connect(stub, "alice", "Alice");
		expect(await nextMessage(alice)).toMatchObject({ state: { round: 0 } });

		let pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "reset" }));
		expect(await pending).toMatchObject({ state: { round: 1 } });

		pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "vote", value: "5", round: 0 }));
		expect(await pending).toMatchObject({ myVote: null });

		pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "vote", value: "5", round: 1 }));
		expect(await pending).toMatchObject({ myVote: "5" });
	});

	it("shares a countdown timer and clears it on reveal", async () => {
		const stub = await initRoom("room-timer", "タイマー");
		const alice = await connect(stub, "alice", "Alice");
		await nextMessage(alice);

		type TimerState = {
			state: { timer: { durationMs: number; remainingMs: number } | null };
		};
		let pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "startTimer", durationSec: 60 }));
		const started = (await pending) as TimerState;
		expect(started.state.timer?.durationMs).toBe(60_000);
		expect(started.state.timer?.remainingMs).toBeGreaterThan(59_000);
		expect(started.state.timer?.remainingMs).toBeLessThanOrEqual(60_000);

		pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "reveal" }));
		expect(((await pending) as TimerState).state.timer).toBeNull();

		pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "startTimer", durationSec: 30 }));
		await pending;
		pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "stopTimer" }));
		expect(((await pending) as TimerState).state.timer).toBeNull();
	});

	it("rejects invalid timer durations", async () => {
		const stub = await initRoom("room-timer-invalid", "タイマー2");
		const alice = await connect(stub, "alice", "Alice");
		await nextMessage(alice);

		for (const durationSec of [0, -1, 1.5, 60 * 60 + 1, "60"]) {
			const pending = nextMessage(alice);
			alice.send(JSON.stringify({ type: "startTimer", durationSec }));
			expect(await pending).toEqual({ type: "error", code: "invalid_timer" });
		}
	});

	it("rejects invalid card values", async () => {
		const stub = await initRoom("room-invalid", "見積もり会3");
		const alice = await connect(stub, "alice", "Alice");
		await nextMessage(alice);

		const pending = nextMessage(alice);
		alice.send(JSON.stringify({ type: "vote", value: "999" }));
		const message = (await pending) as { type: string; message: string };
		expect(message.type).toBe("error");
	});

	it("removes a participant once their last socket disconnects", async () => {
		const id = env.POKER_ROOM.idFromName("room-disconnect");
		const stub = env.POKER_ROOM.get(id);
		const alice = await connect(stub, "alice", "Alice");
		await nextMessage(alice);

		await runInDurableObject(stub, async (instance: PokerRoom) => {
			// biome-ignore lint/suspicious/noExplicitAny: private フィールドをテストのために参照する
			const room = (instance as any).room;
			expect(Object.keys(room.participants)).toEqual(["alice"]);
		});

		alice.close();
		// close イベントの伝播を待つ
		await new Promise((resolve) => setTimeout(resolve, 50));

		await runInDurableObject(stub, async (instance: PokerRoom) => {
			// biome-ignore lint/suspicious/noExplicitAny: private フィールドをテストのために参照する
			const room = (instance as any).room;
			expect(Object.keys(room.participants)).toEqual([]);
		});
	});

	it("schedules deletion ROOM_TTL_MS after the last update", async () => {
		const before = Date.now();
		const stub = await initRoom("room-ttl", "スプリント3");
		await runInDurableObject(stub, async (_instance, state) => {
			const alarm = await state.storage.getAlarm();
			expect(alarm).toBeGreaterThanOrEqual(before + ROOM_TTL_MS);
			expect(alarm).toBeLessThanOrEqual(Date.now() + ROOM_TTL_MS);
		});
	});

	it("deletes an idle room when the alarm fires", async () => {
		const stub = await initRoom("room-expire", "スプリント4");
		expect(await runDurableObjectAlarm(stub)).toBe(true);

		const res = await stub.fetch("https://poker-room.internal/info");
		expect(await res.json()).toEqual({ roomName: "", exists: false });
		await runInDurableObject(stub, async (_instance, state) => {
			expect(await state.storage.get("room")).toBeUndefined();
			expect(await state.storage.getAlarm()).toBeNull();
		});
	});

	it("keeps a room with connected participants and extends the alarm", async () => {
		const stub = await initRoom("room-expire-active", "スプリント5");
		const alice = await connect(stub, "alice", "Alice");
		await nextMessage(alice);

		const before = Date.now();
		expect(await runDurableObjectAlarm(stub)).toBe(true);

		const res = await stub.fetch("https://poker-room.internal/info");
		expect(await res.json()).toEqual({ roomName: "スプリント5", exists: true });
		await runInDurableObject(stub, async (_instance, state) => {
			expect(await state.storage.getAlarm()).toBeGreaterThanOrEqual(
				before + ROOM_TTL_MS,
			);
		});
		alice.close();
	});
});
