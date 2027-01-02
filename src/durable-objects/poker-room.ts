import { DurableObject } from "cloudflare:workers";
import type { Bindings } from "../bindings";
import {
	CARD_DECK,
	type ClientMessage,
	MAX_TIMER_SEC,
	type Participant,
	type RoomState,
	type ServerMessage,
} from "../types";
import {
	countUsage,
	type DailyUsage,
	oldestKeptDate,
	type UsageKind,
	usageDate,
} from "../usage-stats";

interface StoredRoom {
	roomName: string;
	revealed: boolean;
	participants: Record<string, Participant>;
	/** 導入前に保存された部屋には無いので、読むときは `?? 0` で扱う */
	round?: number;
	/** タイマー導入前に保存された部屋には無いので、読むときは `?? null` で扱う */
	timer?: { durationMs: number; endsAt: number } | null;
	/**
	 * 投票した後、公開の前に抜けた人の id。戻った人を数えないために残し、公開したら人数だけにする。
	 * ほかの参加者には送らない。
	 */
	leftVoterIds?: string[];
	leftBeforeReveal?: number;
}

/** 最後に更新されてからこの期間が過ぎた部屋は削除する (トップページの「最近開いた部屋」の14日より長くとる) */
export const ROOM_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const USAGE_PREFIX = "usage:";
/** 数えるのをやめた後も残り続けないように、最後に数えてからこの期間で合計をすべて消す (13か月より少し長い) */
const USAGE_TTL_MS = 400 * 24 * 60 * 60 * 1000;

/** 入室と退室を繰り返されても保存量が増え続けないよう、抜けた人の id はこの件数までにする */
export const MAX_LEFT_VOTERS = 100;

// 毎回新しいオブジェクトを返すこと。定数を共有すると、同じ isolate に載った
// 別の部屋の DO どうしが同じオブジェクトを書き換え合い、部屋名や参加者が混ざる。
function emptyRoom(): StoredRoom {
	return { roomName: "", revealed: false, participants: {}, timer: null };
}

/**
 * 1つの見積もりの「セッション（部屋）」を表す Durable Object。
 *
 * - 部屋ごとに1インスタンスが作られ、参加者全員のWebSocket接続をこのインスタンスが集約する。
 * - 状態（参加者・投票）はメモリではなく `ctx.storage` に保存するため、
 *   アイドル時にDOがハイバネートされても、再開時に状態を失わない。
 * - WebSocket Hibernation API（acceptWebSocket / webSocketMessage / webSocketClose）を使うことで、
 *   誰も通信していない間はDO自体を眠らせ、課金・リソースを節約できる。
 * - 更新のたびに alarm を ROOM_TTL_MS 後へ延ばし、使われなくなった部屋はストレージごと削除する。
 *
 * 詳しい解説は docs/SESSION.md を参照。
 */
export class PokerRoom extends DurableObject<Bindings> {
	private room: StoredRoom = emptyRoom();
	private readonly ready: Promise<void>;

	constructor(ctx: DurableObjectState, env: Bindings) {
		super(ctx, env);
		// ハイバネート復帰時（コンストラクタが再実行されるとき）に永続化済みの状態を読み戻す
		this.ready = ctx.blockConcurrencyWhile(async () => {
			const stored = await ctx.storage.get<StoredRoom>("room");
			if (stored) this.room = stored;
		});
	}

	async fetch(request: Request): Promise<Response> {
		await this.ready;
		const url = new URL(request.url);

		if (request.method === "POST" && url.pathname.endsWith("/init")) {
			const body = await request
				.json<{ roomName?: string }>()
				.catch((): { roomName?: string } => ({}));
			if (!this.room.roomName && body.roomName) {
				this.room.roomName = body.roomName.slice(0, 100);
				await this.persist();
				this.ctx.waitUntil(countUsage(this.env, "rooms", this.room.roomName));
			}
			return Response.json({ roomName: this.room.roomName });
		}

		if (request.method === "GET" && url.pathname.endsWith("/info")) {
			return Response.json({
				roomName: this.room.roomName,
				exists:
					this.room.roomName !== "" ||
					Object.keys(this.room.participants).length > 0,
			});
		}

		if (request.headers.get("Upgrade") !== "websocket") {
			return new Response("Expected a WebSocket upgrade request", {
				status: 426,
			});
		}

		const userId = url.searchParams.get("userId");
		const name = url.searchParams.get("name");
		if (!userId || !name) {
			return new Response("Missing userId/name query params", { status: 400 });
		}

		const { 0: client, 1: server } = new WebSocketPair();

		// tag に userId を紐付けておくと、後から `ctx.getTags(ws)` / `ctx.getWebSockets(userId)` で
		// 「このソケットは誰のものか」「この人は他にも接続を持っているか」を復元できる。
		this.ctx.acceptWebSocket(server, [userId]);

		this.room.participants[userId] ??= {
			id: userId,
			name,
			vote: null,
			isSpectator: false,
			awaitingJoin: true,
		};
		const participant = this.room.participants[userId];
		if (participant) {
			participant.name = name;
			delete participant.hasLeft;
		}
		await this.persist();
		this.broadcastState();

		return new Response(null, { status: 101, webSocket: client });
	}

	async webSocketMessage(
		ws: WebSocket,
		raw: string | ArrayBuffer,
	): Promise<void> {
		await this.ready;
		const userId = this.ctx.getTags(ws)[0];
		const participant = userId ? this.room.participants[userId] : undefined;
		if (!participant) return;

		let message: ClientMessage;
		try {
			const text =
				typeof raw === "string" ? raw : new TextDecoder().decode(raw);
			message = JSON.parse(text);
		} catch {
			this.send(ws, { type: "error", code: "invalid_message" });
			return;
		}

		switch (message.type) {
			case "join": {
				participant.name = message.name.trim().slice(0, 40) || participant.name;
				this.setSpectator(participant, Boolean(message.isSpectator));
				if (participant.isSpectator) {
					this.room.leftVoterIds = this.leftVoterIds.filter(
						(id) => id !== participant.id,
					);
				}
				break;
			}
			case "vote": {
				if (message.round !== undefined && message.round !== this.round) {
					this.sendState(ws);
					return;
				}
				if (this.room.revealed) {
					this.send(ws, { type: "error", code: "vote_after_reveal" });
					return;
				}
				if (!(CARD_DECK as readonly string[]).includes(message.value)) {
					this.send(ws, { type: "error", code: "invalid_card" });
					return;
				}
				participant.vote = message.value;
				delete participant.awaitingJoin;
				break;
			}
			case "reveal": {
				// 2人が同時に押すこともある。数え直すと、公開した瞬間の記録が変わる
				if (!this.room.revealed) {
					this.recordReveal();
					this.countReveal();
				}
				this.room.revealed = true;
				this.room.timer = null;
				break;
			}
			case "reset": {
				this.room.revealed = false;
				this.room.round = this.round + 1;
				this.room.timer = null;
				this.forgetLeavers();
				for (const p of Object.values(this.room.participants)) {
					p.vote = null;
					p.isSpectator = p.isSpectatorNext ?? p.isSpectator;
					delete p.isSpectatorNext;
					delete p.countedAtReveal;
				}
				break;
			}
			case "rename": {
				participant.name = message.name.trim().slice(0, 40) || participant.name;
				break;
			}
			case "startTimer": {
				const { durationSec } = message;
				if (
					!Number.isInteger(durationSec) ||
					durationSec <= 0 ||
					durationSec > MAX_TIMER_SEC
				) {
					this.send(ws, { type: "error", code: "invalid_timer" });
					return;
				}
				const durationMs = durationSec * 1000;
				this.room.timer = { durationMs, endsAt: Date.now() + durationMs };
				break;
			}
			case "stopTimer": {
				this.room.timer = null;
				break;
			}
			default:
				return;
		}

		await this.persist();
		this.broadcastState();
	}

	async webSocketClose(ws: WebSocket): Promise<void> {
		await this.handleDisconnect(ws);
	}

	async webSocketError(ws: WebSocket): Promise<void> {
		await this.handleDisconnect(ws);
	}

	private async handleDisconnect(ws: WebSocket): Promise<void> {
		await this.ready;
		const userId = this.ctx.getTags(ws)[0];
		if (!userId) return;

		// 同じ人が別タブ/別デバイスでまだ繋がっていれば、参加者としては残す
		const hasOtherConnection = this.ctx
			.getWebSockets(userId)
			.some((socket) => socket !== ws);
		if (!hasOtherConnection) {
			this.leave(userId);
			if (this.ctx.getWebSockets().every((socket) => socket === ws)) {
				this.forgetLeavers();
			}
			await this.persist();
		}
		this.broadcastState();
	}

	/**
	 * 公開したときにいた人の切り替えは、次の回まで待つ。すぐ変えると、話している間に平均や両端の人が変わる。
	 * つなぎ直している間に公開された人は、切り替えたのではないので、その回から反映する。
	 */
	private setSpectator(participant: Participant, isSpectator: boolean): void {
		const { countedAtReveal, awaitingJoin } = participant;
		delete participant.awaitingJoin;
		delete participant.isSpectatorNext;
		if (countedAtReveal === undefined || awaitingJoin) {
			participant.isSpectator = isSpectator;
			if (awaitingJoin && countedAtReveal !== undefined) {
				participant.countedAtReveal = !isSpectator;
			}
		} else if (participant.isSpectator !== isSpectator) {
			participant.isSpectatorNext = isSpectator;
		}
	}

	private leave(userId: string): void {
		const participant = this.room.participants[userId];
		if (!participant) return;
		const { vote, isSpectator, countedAtReveal } = participant;
		if (this.room.revealed && (vote !== null || countedAtReveal)) {
			participant.hasLeft = true;
			return;
		}
		delete this.room.participants[userId];
		if (!this.room.revealed && vote !== null && !isSpectator) {
			this.room.leftVoterIds = [
				...new Set([...this.leftVoterIds, userId]),
			].slice(-MAX_LEFT_VOTERS);
		}
	}

	private recordReveal(): void {
		for (const p of Object.values(this.room.participants)) {
			p.countedAtReveal = !p.isSpectator;
		}
		// 戻った時点で外すと、投票し直さずにまた抜けたときに、票が抜けたことが分からなくなる
		this.room.leftBeforeReveal = this.leftVoterIds.filter(
			(id) => !this.room.participants[id],
		).length;
		this.room.leftVoterIds = [];
	}

	/** 1人での試し使いは数えない */
	private countReveal(): void {
		const voters = Object.values(this.room.participants).filter(
			(p) => !p.isSpectator && p.vote !== null,
		);
		if (voters.length < 2) return;
		this.ctx.waitUntil(countUsage(this.env, "reveals", this.room.roomName));
	}

	/** 利用数の合計を置くインスタンスだけで呼ぶ (src/usage-stats.ts)。部屋では使わない */
	async addUsage(kind: UsageKind): Promise<void> {
		const now = Date.now();
		const key = USAGE_PREFIX + usageDate(now);
		const day = (await this.ctx.storage.get<DailyUsage>(key)) ?? {
			date: usageDate(now),
			rooms: 0,
			reveals: 0,
		};
		day[kind] += 1;
		await this.ctx.storage.put(key, day);
		await this.ctx.storage.setAlarm(now + USAGE_TTL_MS);
		await this.deleteOldUsage(now);
	}

	async listUsage(): Promise<DailyUsage[]> {
		await this.deleteOldUsage(Date.now());
		const days = await this.ctx.storage.list<DailyUsage>({
			prefix: USAGE_PREFIX,
		});
		return [...days.values()];
	}

	private async deleteOldUsage(now: number): Promise<void> {
		const old = await this.ctx.storage.list({
			prefix: USAGE_PREFIX,
			end: USAGE_PREFIX + oldestKeptDate(now),
		});
		for (const key of old.keys()) await this.ctx.storage.delete(key);
	}

	/** 抜けた人の記録は、その回の間だけ残す。リセットしたときと、誰もいなくなったときに消す */
	private forgetLeavers(): void {
		this.room.leftVoterIds = [];
		this.room.leftBeforeReveal = 0;
		for (const [id, p] of Object.entries(this.room.participants)) {
			if (p.hasLeft) delete this.room.participants[id];
		}
	}

	async alarm(): Promise<void> {
		await this.ready;
		// 接続したまま期限を迎えた (ずっと画面を開きっぱなし) 部屋は消さずに延長する
		if (this.ctx.getWebSockets().length > 0) {
			await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL_MS);
			return;
		}
		await this.ctx.storage.deleteAll();
		this.room = emptyRoom();
	}

	private async persist(): Promise<void> {
		await this.ctx.storage.put("room", this.room);
		await this.ctx.storage.setAlarm(Date.now() + ROOM_TTL_MS);
	}

	private get round(): number {
		return this.room.round ?? 0;
	}

	private get leftVoterIds(): string[] {
		return this.room.leftVoterIds ?? [];
	}

	private toPublicState(): RoomState {
		const timer = this.room.timer ?? null;
		const participants = Object.values(this.room.participants);
		// この記録が無い版で公開した部屋では、後から入った人を見分けられない
		const recorded =
			this.room.revealed &&
			participants.some((p) => p.countedAtReveal !== undefined);
		return {
			roomId: this.ctx.id.toString(),
			roomName: this.room.roomName,
			round: this.round,
			revealed: this.room.revealed,
			participants: participants.map((p) => ({
				id: p.id,
				name: p.name,
				isSpectator: p.isSpectator,
				isSpectatorNext: p.isSpectatorNext,
				joinedAfterReveal: recorded && p.countedAtReveal === undefined,
				hasVoted: p.vote !== null,
				vote: this.room.revealed ? p.vote : null,
				hasLeft: p.hasLeft ?? false,
			})),
			leftBeforeReveal: this.room.leftBeforeReveal ?? 0,
			// この記録が無い版で公開した部屋は、票が抜けたかが分からないので false になる
			allRevealedVotesCounted: participants.every(
				(p) =>
					p.vote === null ||
					p.countedAtReveal === false ||
					(p.countedAtReveal === true && !p.isSpectator),
			),
			timer: timer && {
				durationMs: timer.durationMs,
				remainingMs: Math.max(0, timer.endsAt - Date.now()),
			},
		};
	}

	private send(ws: WebSocket, message: ServerMessage): void {
		ws.send(JSON.stringify(message));
	}

	private broadcastState(): void {
		const state = this.toPublicState();
		for (const ws of this.ctx.getWebSockets()) this.sendState(ws, state);
	}

	private sendState(ws: WebSocket, state = this.toPublicState()): void {
		const userId = this.ctx.getTags(ws)[0];
		const myVote = (userId && this.room.participants[userId]?.vote) || null;
		this.send(ws, { type: "state", state, myVote });
	}
}
