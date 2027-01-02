/** 公開結果を伝える文の組み立て。テストできるよう、DOM にも表示中の言語にも依存しない */
import type { Messages } from "../i18n";
import type { VoteOutcome, VoteResult } from "../vote-stats";

export type SummaryPart = "verdict" | "hint" | "average" | "leftVotes";

/** まとめに出す順番。割れたときは、手札にない数字の平均が答えに見えないよう、理由を聞く案内を先にする */
export function summaryOrder(outcome: VoteOutcome): SummaryPart[] {
	return outcome.kind === "split"
		? ["verdict", "hint", "average", "leftVotes"]
		: ["verdict", "average", "leftVotes", "hint"];
}

export function verdictText(
	{
		outcome,
		askUnsure,
		unsure,
	}: Pick<VoteResult, "outcome" | "askUnsure" | "unsure">,
	text: Messages["room"]["result"],
): { verdict: string; hints: string[] } {
	const [verdict, hint] = outcomeText(outcome, text);
	const hints = hint ? [hint] : [];
	if (askUnsure === "everyone") hints.push(text.everyoneUnsureHint);
	else if (askUnsure)
		hints.push(hint ? text.alsoUnsureHint(unsure) : text.unsureHint(unsure));
	return { verdict, hints };
}

function outcomeText(
	outcome: VoteOutcome,
	text: Messages["room"]["result"],
): [verdict: string, hint?: string] {
	switch (outcome.kind) {
		case "noVoters":
			return [text.noVoters, text.noVotersHint];
		case "oneVoter":
			return [text.oneVoter, text.oneVoterHint];
		case "noNumbers":
			return [text.noNumbers];
		case "oneNumber":
			return [text.oneNumber(outcome.value)];
		case "split":
			return outcome.neighbors
				? [text.splitNeighbors, text.splitNeighborsHint]
				: [text.split, text.splitHint];
		case "unanimous":
			return [text.unanimous];
		case "sameNumbers":
			return [text.sameNumbers(outcome.value)];
		case "sameNumbersLeft":
			return [text.sameNumbersLeft(outcome.value)];
	}
}
