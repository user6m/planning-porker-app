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
	/** 数字は同じだが、未投票や「?」「☕」の人、消えた票があって、全員一致とは言えない */
	| { kind: "sameNumbers"; value: CardValue };

export interface VoteResult {
	outcome: VoteOutcome;
	average: number | null;
	notVoted: number;
	unsure: number;
	coffee: number;
	spectatorVotes: number;
	lostVotes: number;
}

/**
 * 公開結果のまとめ。観戦者の票は、件数だけ数えて結果には含めない。
 * lostVotes は、公開した後に退出や再読み込みで消えた票の数。残りが同じ数字でも、
 * 消えた票は違ったかもしれないので、全員一致とは言わない。
 */
export function voteResult(
	participants: ReadonlyArray<
		Pick<RoomState["participants"][number], "vote" | "isSpectator">
	>,
	lostVotes = 0,
): VoteResult {
	const votes = participants.filter((p) => !p.isSpectator).map((p) => p.vote);
	const count = (value: CardValue | null) =>
		votes.filter((v) => v === value).length;
	const outcome = voteOutcome(votes);
	return {
		outcome:
			lostVotes > 0 && outcome.kind === "unanimous"
				? { kind: "sameNumbers", value: outcome.value }
				: outcome,
		lostVotes,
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
