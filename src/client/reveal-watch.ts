/**
 * この画面が票の公開を見届けたかと、公開後に抜けた票の数を求める。DOM に依存しない。
 *
 * 退出や再読み込みをした人の票は、部屋に残らない。見届けていない画面では、
 * 今ある票が公開時の票のすべてかが分からないので、全員一致と言ってはいけない。
 */
import type { RoomState } from "../types";

type Participants = ReadonlyArray<
	Pick<RoomState["participants"][number], "id" | "vote" | "isSpectator">
>;

export type RevealWatch =
	| { phase: "open"; round: number }
	/** 名前と票は残さず、公開時に票が数えられた人のidだけを覚える */
	| { phase: "witnessed"; round: number; voterIds: string[] }
	| { phase: "missed"; round: number };

/**
 * 状態が届くたびに呼ぶ。
 * firstOfConnection は、接続して最初に届いた状態か。切断中に公開と退出が続けて起きたかも
 * しれないので、最初から公開済みなら、直前に公開前を見ていても見届けたことにしない。
 */
export function watchReveal(
	previous: RevealWatch | null,
	state: { round: number; revealed: boolean; participants: Participants },
	firstOfConnection: boolean,
): RevealWatch {
	const { round, revealed, participants } = state;
	if (!revealed) return { phase: "open", round };
	if (previous?.round === round && previous.phase !== "open") return previous;
	if (previous?.round !== round || firstOfConnection) {
		return { phase: "missed", round };
	}
	return {
		phase: "witnessed",
		round,
		voterIds: participants
			.filter((p) => !p.isSpectator && p.vote !== null)
			.map((p) => p.id),
	};
}

/** 公開後に抜けた票の数。見届けていなければ null。観戦に替えただけの人は含めない */
export function lostVotes(
	watch: RevealWatch | null,
	participants: Participants,
): number | null {
	if (watch?.phase !== "witnessed") return null;
	return watch.voterIds.filter(
		(id) => !participants.some((p) => p.id === id && p.vote !== null),
	).length;
}
