import { describe, expect, it } from "vitest";
import type { CardValue } from "../src/types";
import { averageVote, formatAverage, voteResult } from "../src/vote-stats";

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
	const intact = { leftBeforeReveal: 0, allRevealedVotesCounted: true };
	const voter = (vote: CardValue | null) => ({
		vote,
		isSpectator: false,
		joinedAfterReveal: false,
	});
	const outcome = (...votes: (CardValue | null)[]) =>
		voteResult(votes.map(voter), intact).outcome;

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
				{ vote: "13", isSpectator: true, joinedAfterReveal: false },
				{ vote: null, isSpectator: true, joinedAfterReveal: false },
			],
			intact,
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
				intact,
			),
		).toMatchObject({ notVoted: 1, unsure: 2, coffee: 1 });
	});

	it("投票されたのに数えていない票があれば、全員一致としない", () => {
		const same = [voter("3"), voter("3")];
		expect(voteResult(same, intact).outcome.kind).toBe("unanimous");
		expect(voteResult(same, { ...intact, leftBeforeReveal: 1 })).toMatchObject({
			outcome: { kind: "sameNumbersLeft", value: "3" },
			leftBeforeReveal: 1,
		});
		expect(
			voteResult(same, { ...intact, allRevealedVotesCounted: false }).outcome,
		).toEqual({ kind: "sameNumbersLeft", value: "3" });
	});

	it("ほかの人が投票して抜けたなら、投票する人は1人だけとは言わない", () => {
		const left = { ...intact, leftBeforeReveal: 1 };
		expect(voteResult([voter("3")], left).outcome).toEqual({
			kind: "oneNumber",
			value: "3",
		});
		expect(voteResult([voter("?")], left).outcome).toEqual({
			kind: "noNumbers",
		});
	});

	it("比べる相手がいる回で「?」があれば、「?」の人に聞く", () => {
		const ask = (...votes: (CardValue | null)[]) =>
			voteResult(votes.map(voter), intact).askUnsure;
		expect(ask("3", "8", "?")).toBe("some");
		expect(ask("3", "3", "?", "?")).toBe("some");
		expect(ask("?", "☕")).toBe("some");
		expect(ask("?", null)).toBe("some");
		expect(ask("?", "?")).toBe("everyone");

		expect(ask("3", "8")).toBeNull();
		expect(ask("3", "☕")).toBeNull();
		expect(ask("?")).toBeNull();
		expect(ask()).toBeNull();
	});

	it("「?」の人に聞くかは、観戦者の票では変わらず、抜けた人がいれば1人でも聞く", () => {
		const spectator = {
			vote: "?" as const,
			isSpectator: true,
			joinedAfterReveal: false,
		};
		expect(
			voteResult([voter("3"), voter("5"), spectator], intact).askUnsure,
		).toBeNull();
		expect(
			voteResult([voter("?")], { ...intact, leftBeforeReveal: 1 }).askUnsure,
		).toBe("some");
	});
});
