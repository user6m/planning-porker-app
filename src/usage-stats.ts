// 利用数（作られた部屋と、公開された投票の回数）を、日ごとの合計だけで数える。
//
// 名前、部屋名、部屋コード、投票の中身、利用者のIDは記録しない。部屋名は、動作確認の部屋を除くためだけに受け取る。
// 合計は PokerRoom の1つのインスタンスに置く。専用のクラスを足すと wrangler.jsonc の migrations が変わり、
// デモで試すことも、失敗したリリースを前のバージョンへ戻すこともできなくなる。
import type { Bindings } from "./bindings";

export interface DailyUsage {
	/** 日本時間の日付 (YYYY-MM-DD) */
	date: string;
	rooms: number;
	reveals: number;
}

export type UsageKind = "rooms" | "reveals";

/** 部屋コードは大文字にそろえてから使うので (normalizeRoomId)、小文字の名前に利用者は接続できない */
const STATS_OBJECT_NAME = "usage-stats";

/** リリース時の動作確認 (scripts/smoke.mjs) が作る部屋の名前。変えるときは両方を直す */
const CHECK_ROOM_NAME = "release-check";

const RETENTION_MONTHS = 13;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function usageDate(now: number): string {
	return new Date(now + JST_OFFSET_MS).toISOString().slice(0, 10);
}

/** この日付より前の記録は消す */
export function oldestKeptDate(now: number): string {
	const date = new Date(now + JST_OFFSET_MS);
	date.setUTCMonth(date.getUTCMonth() - RETENTION_MONTHS);
	return date.toISOString().slice(0, 10);
}

/** 記録のない日は 0 で埋め、最初の記録から今日までを新しい順に並べる */
export function fillDays(days: DailyUsage[], now: number): DailyUsage[] {
	const first = days.map(({ date }) => date).sort()[0];
	if (!first) return [];
	const byDate = new Map(days.map((day) => [day.date, day]));
	const filled: DailyUsage[] = [];
	for (let at = now; usageDate(at) >= first; at -= DAY_MS) {
		const date = usageDate(at);
		filled.push(byDate.get(date) ?? { date, rooms: 0, reveals: 0 });
	}
	return filled;
}

function statsStub(env: Bindings) {
	return env.POKER_ROOM.get(env.POKER_ROOM.idFromName(STATS_OBJECT_NAME));
}

/** 数えられなくても見積もりは続けられるように、失敗しても例外を投げない */
export async function countUsage(
	env: Bindings,
	kind: UsageKind,
	roomName: string,
): Promise<void> {
	// 前の公開URLは数えない
	if (env.MOVED_TO || roomName === CHECK_ROOM_NAME) return;
	try {
		await statsStub(env).addUsage(kind);
	} catch (error) {
		console.error("利用数を数えられなかった", error);
	}
}

export async function readUsage(env: Bindings): Promise<DailyUsage[]> {
	const now = Date.now();
	return fillDays(await statsStub(env).listUsage(), now);
}
