import {
	env,
	runDurableObjectAlarm,
	runInDurableObject,
} from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import {
	MAX_LEFT_VOTERS,
	type PokerRoom,
	ROOM_TTL_MS,
} from "../src/durable-objects/poker-room";
import type { ClientMessage, RoomState } from "../src/types";
import { voteResult } from "../src/vote-stats";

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

describe("抜けた人の票", () => {
	/** 参加者を1人つなぐ。state() と result() は、そこまでの操作が届いた後の状態を返す */
	async function enter(stub: DurableObjectStub<PokerRoom>, userId: string) {
		const ws = await connect(stub, userId, userId);
		let latest: RoomState | undefined;
		let onError = () => {};
		ws.addEventListener("message", (event: MessageEvent) => {
			const message = JSON.parse(event.data as string);
			if (message.type === "state") latest = message.state;
			else onError();
		});
		// 部屋は届いた順に返すので、わざと送った不正なメッセージの返事が来れば、それより前の状態も届いている
		const state = async () => {
			await new Promise<void>((resolve) => {
				onError = resolve;
				ws.send("sync");
			});
			return latest as RoomState;
		};
		return {
			state,
			result: async () => {
				const now = await state();
				return voteResult(now.participants, now);
			},
			send: async (message: ClientMessage) => {
				ws.send(JSON.stringify(message));
				await state();
			},
			leave: async () => {
				ws.close();
				await vi.waitFor(() =>
					runInDurableObject(stub, async (instance: PokerRoom) => {
						// biome-ignore lint/suspicious/noExplicitAny: private フィールドをテストのために参照する
						const p = (instance as any).room.participants[userId];
						if (p && !p.hasLeft) throw new Error("まだ退出していない");
					}),
				);
			},
		};
	}

	const stored = (stub: DurableObjectStub<PokerRoom>) =>
		runInDurableObject(stub, async (_instance, state) =>
			JSON.stringify(await state.storage.get("room")),
		);

	/** 3・3・13 に投票した3人 */
	async function threeVoters(name: string) {
		const stub = await initRoom(name, "抜けた票");
		const alice = await enter(stub, "alice");
		const bob = await enter(stub, "bob");
		const carol = await enter(stub, "carol");
		await alice.send({ type: "vote", value: "3" });
		await bob.send({ type: "vote", value: "3" });
		await carol.send({ type: "vote", value: "13" });
		return { stub, alice, bob, carol };
	}

	it("公開前に抜けた票の数を、誰のものかを伝えずに知らせる", async () => {
		const { alice, carol } = await threeVoters("left-before");
		await carol.leave();
		expect((await alice.state()).leftBeforeReveal).toBe(0);

		await alice.send({ type: "reveal" });
		expect(await alice.result()).toMatchObject({
			outcome: { kind: "sameNumbersLeft", value: "3" },
			leftBeforeReveal: 1,
		});
		expect(JSON.stringify(await alice.state())).not.toMatch(/carol|"13"/);
	});

	it("公開前に戻った人は、投票し直していなくても数えない", async () => {
		const { stub, alice, carol } = await threeVoters("left-back");
		await carol.leave();
		const again = await enter(stub, "carol");
		await again.send({ type: "vote", value: "13" });
		await alice.send({ type: "reveal" });
		expect(await alice.result()).toMatchObject({
			outcome: { kind: "split" },
			leftBeforeReveal: 0,
		});
	});

	it("戻って、投票し直さずにまた抜けた人の票も数える", async () => {
		const { stub, alice, carol } = await threeVoters("left-twice");
		await carol.leave();
		await (await enter(stub, "carol")).leave();
		await alice.send({ type: "reveal" });
		expect(await alice.result()).toMatchObject({
			outcome: { kind: "sameNumbersLeft", value: "3" },
			leftBeforeReveal: 1,
		});
	});

	it("続けて抜けても1人と数え、観戦に替えて戻った人は数えない", async () => {
		const { stub, alice, bob, carol } = await threeVoters("left-again");
		await carol.leave();
		const again = await enter(stub, "carol");
		await again.send({ type: "vote", value: "13" });
		await again.leave();
		await bob.leave();
		const watching = await enter(stub, "bob");
		await watching.send({ type: "join", name: "bob", isSpectator: true });
		await watching.leave();
		await alice.send({ type: "reveal" });
		expect((await alice.state()).leftBeforeReveal).toBe(1);
	});

	it("投票していない人と観戦者が抜けても、票が抜けたとは言わない", async () => {
		const { stub, alice, carol } = await threeVoters("left-no-vote");
		await carol.send({ type: "join", name: "carol", isSpectator: true });
		await carol.leave();
		const dave = await enter(stub, "dave");
		await dave.leave();
		await alice.send({ type: "reveal" });
		expect(await alice.result()).toMatchObject({
			outcome: { kind: "unanimous" },
			leftBeforeReveal: 0,
		});
	});

	it("公開した後に退出しても、結果は変わらない", async () => {
		const { stub, alice, carol } = await threeVoters("left-after");
		const dave = await enter(stub, "dave");
		await alice.send({ type: "reveal" });
		const before = await alice.result();
		expect(before).toMatchObject({ outcome: { kind: "split" }, notVoted: 1 });

		await carol.leave();
		await dave.leave();
		expect(await alice.result()).toEqual(before);
		const left = async () =>
			(await alice.state()).participants
				.filter((p) => p.hasLeft)
				.map((p) => p.id);
		expect(await left()).toEqual(["carol", "dave"]);

		const late = await enter(stub, "erin");
		expect(await late.result()).toMatchObject({ outcome: before.outcome });
		await late.leave();
		expect(await alice.result()).toEqual(before);

		await enter(stub, "carol");
		expect(await left()).toEqual(["dave"]);
		expect(await alice.result()).toEqual(before);
	});

	it("公開した後の観戦への切り替えは、リセットするまで結果を変えない", async () => {
		const { stub, alice, carol } = await threeVoters("late-spectate");
		await alice.send({ type: "reveal" });
		const before = await alice.result();
		const spectate = (isSpectator: boolean) =>
			({ type: "join", name: "carol", isSpectator }) as const;
		const carolSpectates = async () =>
			(await alice.state()).participants.find(({ id }) => id === "carol")
				?.isSpectator;

		await carol.send(spectate(true));
		expect(await alice.result()).toEqual(before);
		await carol.leave();
		expect(await alice.result()).toEqual(before);
		const again = await enter(stub, "carol");
		expect(await alice.result()).toEqual(before);
		await alice.send({ type: "reset" });
		expect(await carolSpectates()).toBe(true);

		// 公開の前なら、すぐ効く
		await again.send(spectate(false));
		expect(await carolSpectates()).toBe(false);

		await alice.send({ type: "reveal" });
		await again.send(spectate(true));
		await again.send(spectate(false));
		await alice.send({ type: "reset" });
		expect(await carolSpectates()).toBe(false);
	});

	it("公開した後に観戦を外しても、リセットするまで未投票に数えない", async () => {
		const { alice, carol } = await threeVoters("late-unspectate");
		await carol.send({ type: "join", name: "carol", isSpectator: true });
		await alice.send({ type: "reveal" });
		const before = await alice.result();
		await carol.send({ type: "join", name: "carol", isSpectator: false });
		expect(await alice.result()).toEqual(before);
		await alice.send({ type: "reset" });
		expect((await alice.state()).participants.at(-1)).toMatchObject({
			id: "carol",
			isSpectator: false,
		});
	});

	it("公開したときにいなかった人は、結果に数えない", async () => {
		const { stub, alice, bob, carol } = await threeVoters("late-join");
		const dave = await enter(stub, "dave");
		await dave.leave();
		await carol.leave();
		await alice.send({ type: "reveal" });
		const before = await alice.result();
		expect(before).toMatchObject({ leftBeforeReveal: 1, notVoted: 0 });

		// 投票して抜けた人、投票せずに抜けた人、初めての人
		const late = [];
		for (const id of ["carol", "dave", "erin"])
			late.push(await enter(stub, id));
		expect(await alice.result()).toEqual(before);
		const joined = async () =>
			(await alice.state()).participants
				.filter((p) => p.joinedAfterReveal)
				.map((p) => p.id);
		expect(await joined()).toEqual(["carol", "dave", "erin"]);

		// 結果に数えないので、切り替えはすぐ効く
		await late[2]?.send({ type: "join", name: "erin", isSpectator: true });
		expect(await alice.result()).toEqual(before);
		expect((await alice.state()).participants.at(-1)).toMatchObject({
			id: "erin",
			isSpectator: true,
		});

		await bob.send({ type: "reset" });
		expect(await joined()).toEqual([]);
	});

	it("公開したときに未投票だった人は、戻っても未投票のままにする", async () => {
		const { stub, alice } = await threeVoters("late-back");
		const dave = await enter(stub, "dave");
		await alice.send({ type: "reveal" });
		const before = await alice.result();
		expect(before.notVoted).toBe(1);

		await dave.leave();
		await enter(stub, "dave");
		const { participants } = await alice.state();
		expect(participants.filter((p) => p.joinedAfterReveal)).toEqual([]);
		expect(await alice.result()).toEqual(before);
	});

	it("票のない観戦者の記録は、公開した後でも、退出したら残さない", async () => {
		const { stub, alice } = await threeVoters("late-watcher");
		const erin = await enter(stub, "erin");
		await erin.send({ type: "join", name: "erin", isSpectator: true });
		await alice.send({ type: "reveal" });
		const before = await alice.result();
		await erin.leave();
		expect(await stored(stub)).not.toContain("erin");

		const again = await enter(stub, "erin");
		await again.send({ type: "join", name: "erin", isSpectator: true });
		expect((await alice.state()).participants.at(-1)).toMatchObject({
			id: "erin",
			isSpectator: true,
		});
		expect(await alice.result()).toEqual(before);
	});

	it("観戦者がつなぎ直している間に公開しても、未投票に数えない", async () => {
		const { stub, alice } = await threeVoters("late-reconnect");
		// つないだだけで、「観戦のみ」がまだ届いていない
		const erin = await enter(stub, "erin");
		await alice.send({ type: "reveal" });
		const watching = { type: "join", name: "erin", isSpectator: true } as const;
		await erin.send(watching);
		const result = await alice.result();
		expect(result.notVoted).toBe(0);

		// 2回目からは、本人が切り替えたものとして次の回まで待つ
		await erin.send({ ...watching, isSpectator: false });
		expect(await alice.result()).toEqual(result);
		expect((await alice.state()).participants.at(-1)).toMatchObject({
			id: "erin",
			isSpectator: true,
			isSpectatorNext: false,
		});
	});

	it("投票してから観戦へ替えた人は、公開した後に退出しても残す", async () => {
		const { alice, carol } = await threeVoters("left-spectator");
		await carol.send({ type: "join", name: "carol", isSpectator: true });
		await alice.send({ type: "reveal" });
		const before = await alice.result();
		expect(before).toMatchObject({
			outcome: { kind: "unanimous" },
			spectatorVotes: 1,
		});
		await carol.leave();
		expect(await alice.result()).toEqual(before);
	});

	it("続けて公開を押しても、公開した瞬間の記録は変わらない", async () => {
		const { alice, bob, carol } = await threeVoters("left-double");
		await carol.leave();
		await alice.send({ type: "reveal" });
		await bob.send({ type: "reveal" });
		expect((await alice.state()).leftBeforeReveal).toBe(1);
	});

	it("リセットすると、抜けた人の記録を消す", async () => {
		const { stub, alice, bob, carol } = await threeVoters("left-reset");
		await carol.leave();
		expect(await stored(stub)).toContain("carol");
		await alice.send({ type: "reveal" });
		expect(await stored(stub)).not.toContain("carol");
		await bob.leave();
		expect(await stored(stub)).toContain("bob");

		await alice.send({ type: "reset" });
		expect(await stored(stub)).not.toMatch(/bob|carol/);
		expect(await alice.state()).toMatchObject({
			leftBeforeReveal: 0,
			participants: [{ id: "alice" }],
		});
	});

	it.each([false, true])(
		"誰もいなくなると、抜けた人の記録を消す (公開後: %s)",
		async (revealed) => {
			const { stub, alice, bob, carol } = await threeVoters(
				`left-empty-${revealed}`,
			);
			if (revealed) await alice.send({ type: "reveal" });
			await carol.leave();
			await bob.leave();
			expect(await stored(stub)).toContain("carol");
			await alice.leave();
			expect(await stored(stub)).not.toMatch(/alice|bob|carol/);
		},
	);

	it("抜けた人の記録は、上限までしか増やさない", async () => {
		const { stub, alice, carol } = await threeVoters("left-many");
		await runInDurableObject(stub, async (instance: PokerRoom) => {
			// biome-ignore lint/suspicious/noExplicitAny: private フィールドをテストのために参照する
			(instance as any).room.leftVoterIds = Array.from(
				{ length: MAX_LEFT_VOTERS },
				(_, i) => `left-${i}`,
			);
		});
		await carol.leave();
		await alice.send({ type: "reveal" });
		expect((await alice.state()).leftBeforeReveal).toBe(MAX_LEFT_VOTERS);
	});

	it("この記録がない版で公開した部屋では、全員一致としない", async () => {
		const { alice, bob, carol, stub } = await threeVoters("left-old");
		await alice.send({ type: "reveal" });
		await runInDurableObject(stub, async (instance: PokerRoom) => {
			// biome-ignore lint/suspicious/noExplicitAny: private フィールドをテストのために参照する
			const { participants } = (instance as any).room;
			delete participants.carol;
			delete participants.alice.countedAtReveal;
			delete participants.bob.countedAtReveal;
		});
		await carol.leave();
		await enter(stub, "dave");
		expect(await bob.result()).toMatchObject({
			outcome: { kind: "sameNumbersLeft" },
			notVoted: 1,
		});
	});
});
