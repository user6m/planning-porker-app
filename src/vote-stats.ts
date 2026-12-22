/**
 * 公開後の投票結果の集計。
 * `src/types.ts` と同じく Worker 側とブラウザ側の両方から import できるよう、DOM も Workers も参照しない。
 */
import { CARD_DECK, type CardValue, type RoomState } from "./types";

/**
 * 数値カードの平均。「?」「☕」と未投票 (null) は除く。
 * 数値の票が1つも無いときは null を返す。
 */
export function averageVote(
	votes: ReadonlyArray<CardValue | null>,
): number | null {
	const numbers = votes
		.map((v) => (v === null ? Number.NaN : Number(v)))
		.filter((n) => Number.isFinite(n));
	if (numbers.length === 0) return null;
	return numbers.reduce((sum, n) => sum + n, 0) / numbers.length;
}

/** 平均を小数第1位までに丸めて表示する (5.0 は "5") */
export function formatAverage(value: number): string {
	return String(Math.round(value * 10) / 10);
}

export type VoteOutcome =
	| { kind: "noVoters" | "oneVoter" | "noNumbers" }
	| { kind: "oneNumber"; value: CardValue }
	/** neighbors は、手札で隣り合う2枚に割れたか */
	| { kind: "split"; min: CardValue; max: CardValue; neighbors: boolean }
	| { kind: "unanimous"; value: CardValue }
	/** 数字は同じだが、未投票や「?」「☕」の人がいて、全員一致とは言えない */
	| { kind: "sameNumbers"; value: CardValue }
	/** 今ある数字は同じだが、公開時に数えた票がすべて残っているとは言えない */
	| { kind: "sameNumbersLeft"; value: CardValue };

export interface VoteResult {
	outcome: VoteOutcome;
	average: number | null;
	notVoted: number;
	unsure: number;
	coffee: number;
	spectatorVotes: number;
	lostVotes: number;
}

/** 公開時に数えた票の、その後 */
export interface VotesSinceReveal {
	/** すべて今も数えているか。公開の瞬間を見ていない画面では分からないので false */
	allCounted: boolean;
	/** 退出や再読み込みで抜けた票の数。観戦に替えた人の票は spectatorVotes で伝えるので含めない */
	lost: number;
}

/**
 * 公開結果のまとめ。観戦者の票は、件数だけ数えて結果には含めない。
 * 数えなくなった票は違う数字だったかもしれないので、すべて残っているときだけ全員一致と言う。
 */
export function voteResult(
	participants: ReadonlyArray<
		Pick<RoomState["participants"][number], "vote" | "isSpectator">
	>,
	sinceReveal: VotesSinceReveal,
): VoteResult {
	const votes = participants.filter((p) => !p.isSpectator).map((p) => p.vote);
	const count = (value: CardValue | null) =>
		votes.filter((v) => v === value).length;
	const outcome = voteOutcome(votes);
	return {
		outcome:
			!sinceReveal.allCounted &&
			(outcome.kind === "unanimous" || outcome.kind === "sameNumbers")
				? { kind: "sameNumbersLeft", value: outcome.value }
				: outcome,
		lostVotes: sinceReveal.lost,
		average: averageVote(votes),
		notVoted: count(null),
		unsure: count("?"),
		coffee: count("☕"),
		spectatorVotes: participants.filter((p) => p.isSpectator && p.vote !== null)
			.length,
	};
}

function voteOutcome(votes: ReadonlyArray<CardValue | null>): VoteOutcome {
	if (votes.length === 0) return { kind: "noVoters" };
	if (votes.length === 1) return { kind: "oneVoter" };

	const numbers = votes
		.filter((v): v is CardValue => v !== null && Number.isFinite(Number(v)))
		.sort((a, b) => Number(a) - Number(b));
	const min = numbers[0];
	const max = numbers.at(-1);
	if (min === undefined || max === undefined) return { kind: "noNumbers" };
	if (numbers.length === 1) return { kind: "oneNumber", value: min };
	if (min !== max) {
		const neighbors = CARD_DECK.indexOf(max) - CARD_DECK.indexOf(min) === 1;
		return { kind: "split", min, max, neighbors };
	}
	return {
		kind: numbers.length === votes.length ? "unanimous" : "sameNumbers",
		value: min,
	};
}
