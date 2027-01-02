import { describe, expect, it } from "vitest";
import { verdictText } from "../src/client/verdict-text";
import { type Locale, messagesFor } from "../src/i18n";
import type { CardValue } from "../src/types";
import { voteResult } from "../src/vote-stats";

const hints = (locale: Locale, ...votes: (CardValue | null)[]) =>
	verdictText(
		voteResult(
			votes.map((vote) => ({
				vote,
				isSpectator: false,
				joinedAfterReveal: false,
			})),
			{ leftBeforeReveal: 0, allRevealedVotesCounted: true },
		),
		messagesFor(locale).room.result,
	).hints;

describe("verdictText", () => {
	it("票が割れて「?」もあるときは、両端への案内の後に「?」の人への案内を続ける", () => {
		expect(hints("ja", "1", "8", "?")).toEqual([
			"両端の理由を聞いてみましょう。",
			"「?」の人には、わからない点を。",
		]);
		expect(hints("en", "1", "8", "?")).toEqual([
			"Ask both ends for their reasons.",
			"Ask the “?” voter what's unclear.",
		]);
		expect(hints("ja", "5", "8", "?")).toEqual([
			"それぞれの理由を聞いてみましょう。",
			"「?」の人には、わからない点を。",
		]);
	});

	it("数字が割れていなければ、「?」の人への案内だけを出す", () => {
		for (const votes of [
			["3", "3", "?"],
			["3", "?"],
			["?", "☕"],
		] as const) {
			expect(hints("ja", ...votes)).toEqual([
				"「?」の人に、わからない点を聞きましょう。",
			]);
			expect(hints("en", ...votes)).toEqual([
				"Ask the “?” voter what's unclear.",
			]);
		}
	});

	it("「?」が2人以上なら、カードが隠れていても気づけるよう人数を添える", () => {
		expect(hints("ja", "1", "8", "?", "?")[1]).toBe(
			"「?」の2人には、わからない点を。",
		);
		expect(hints("ja", "3", "?", "?")).toEqual([
			"「?」の2人に、わからない点を聞きましょう。",
		]);
		expect(hints("en", "3", "?", "?")).toEqual([
			"Ask the 2 “?” voters what's unclear.",
		]);
	});

	it("全員が「?」のときは、出し合う案内だけを出す", () => {
		expect(hints("ja", "?", "?")).toEqual([
			"わからない点を出し合ってみましょう。",
		]);
		expect(hints("en", "?", "?")).toEqual([
			"Share what's unclear with each other.",
		]);
	});

	it("「?」がない回と1人だけの回の案内は変えない", () => {
		expect(hints("ja", "1", "8")).toEqual(["両端の理由を聞いてみましょう。"]);
		expect(hints("ja", "3", "☕")).toEqual([]);
		expect(hints("ja", "?")).toEqual(["ほかの人も投票すると比べられます。"]);
	});
});
