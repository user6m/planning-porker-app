import { describe, expect, it } from "vitest";
import type { CardValue } from "../src/types";
import {
	averageVote,
	countLostVotes,
	formatAverage,
	voteResult,
	voterIds,
} from "../src/vote-stats";

describe("averageVote", () => {
	it("数値カードの平均を返す", () => {
		expect(averageVote(["1", "2", "3"])).toBe(2);
	});

	it("「?」「☕」と未投票は平均に含めない", () => {
		expect(averageVote(["3", "?", "5", "☕", null])).toBe(4);
	});

	it("0 は数値の票として数える", () => {
		expect(averageVote(["0", "8"])).toBe(4);
	});

	it("数値の票が無ければ null を返す", () => {
		expect(averageVote([])).toBeNull();
		expect(averageVote(["?", "☕", null])).toBeNull();
	});
});

describe("formatAverage", () => {
	it("小数第1位までに丸め、整数なら小数点を付けない", () => {
		expect(formatAverage(5)).toBe("5");
		expect(formatAverage(13 / 3)).toBe("4.3");
		expect(formatAverage(2.25)).toBe("2.3");
	});
});

describe("voteResult", () => {
	const voter = (vote: CardValue | null) => ({ vote, isSpectator: false });
	const outcome = (...votes: (CardValue | null)[]) =>
		voteResult(votes.map(voter), 0).outcome;

	it("2人以上の全員が同じ数字を出したときだけ全員一致とする", () => {
		expect(outcome("5", "5")).toEqual({ kind: "unanimous", value: "5" });
		for (const other of [null, "?", "☕"] as const) {
			expect(outcome("5", "5", other)).toEqual({
				kind: "sameNumbers",
				value: "5",
			});
		}
		expect(outcome("5")).toEqual({ kind: "oneVoter" });
	});

	it("割れたら、数の大きさで最小と最大を選ぶ", () => {
		expect(outcome("3", "13", "2", "?")).toEqual({
			kind: "split",
			min: "2",
			max: "13",
			neighbors: false,
		});
		expect(outcome("5", "3", "3")).toMatchObject({ neighbors: true });
	});

	it("数字の票が1つ以下の回を区別する", () => {
		expect(outcome("8", "?")).toEqual({ kind: "oneNumber", value: "8" });
		expect(outcome("?", "☕", null)).toEqual({ kind: "noNumbers" });
		expect(outcome()).toEqual({ kind: "noVoters" });
	});

	it("観戦者の票は結果に含めず、件数だけ数える", () => {
		const result = voteResult(
			[
				voter("5"),
				voter("5"),
				{ vote: "13", isSpectator: true },
				{ vote: null, isSpectator: true },
			],
			0,
		);
		expect(result).toMatchObject({
			outcome: { kind: "unanimous", value: "5" },
			average: 5,
			notVoted: 0,
			spectatorVotes: 1,
		});
	});

	it("数字以外の票と未投票の人数を数える", () => {
		expect(
			voteResult(
				[voter("3"), voter("?"), voter("?"), voter("☕"), voter(null)],
				0,
			),
		).toMatchObject({ notVoted: 1, unsure: 2, coffee: 1 });
	});

	it("公開後に票が抜けたか、抜けたか分からないときは、全員一致としない", () => {
		const left = [voter("3"), voter("3")];
		expect(voteResult(left, 1)).toMatchObject({
			outcome: { kind: "sameNumbersLeft", value: "3" },
			lostVotes: 1,
		});
		expect(voteResult(left, null).outcome.kind).toBe("sameNumbersLeft");
		expect(voteResult(left, 0).outcome.kind).toBe("unanimous");
	});
});

describe("countLostVotes", () => {
	const person = (id: string, vote: CardValue | null, isSpectator = false) => ({
		id,
		vote,
		isSpectator,
	});
	const atReveal = voterIds([
		person("a", "5"),
		person("b", "13"),
		person("c", null),
		person("d", "8", true),
	]);

	it("退出した人と、票が消えた人を数える", () => {
		expect(countLostVotes(atReveal, [person("a", "5")])).toBe(1);
		expect(
			countLostVotes(atReveal, [person("a", null), person("b", "13")]),
		).toBe(1);
	});

	it("観戦者や未投票の人が抜けても、観戦に替えただけでも数えない", () => {
		expect(
			countLostVotes(atReveal, [person("a", "5"), person("b", "13", true)]),
		).toBe(0);
	});
});
