import { describe, expect, it } from "vitest";
import { verdictText } from "../src/client/verdict-text";
import { type Locale, messagesFor } from "../src/i18n";
import type { CardValue } from "../src/types";
import { voteResult } from "../src/vote-stats";

const hints = (locale: Locale, ...votes: (CardValue | null)[]) =>
	verdictText(
		voteResult(
			votes.map((vote) => ({ vote, isSpectator: false })),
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
			"And ask “?” voters what's unclear.",
		]);
		expect(hints("ja", "5", "8", "?")).toHaveLength(2);
	});

	it("数字が割れていなければ、「?」の人への案内だけを出す", () => {
		for (const votes of [
			["3", "3", "?"],
			["3", "?"],
			["?", "☕"],
		] as const) {
			expect(hints("ja", ...votes)).toEqual([
				"「?」の人に、わからない点を聞いてみましょう。",
			]);
			expect(hints("en", ...votes)).toEqual(["Ask “?” voters what's unclear."]);
		}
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
