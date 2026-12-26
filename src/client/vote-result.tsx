/**
 * 公開結果のまとめ。一致したか割れたかを言葉で伝え、割れたら理由を聞く相手 (両端の人) を示す。
 * 全員分の一覧は Table に任せる。
 */
import type { FC } from "hono/jsx/dom";
import type { CardValue, RoomState } from "../types";
import {
	formatAverage,
	type VoteOutcome,
	type VoteResult,
} from "../vote-stats";
import { t } from "./locale";

type Participant = RoomState["participants"][number];

/** 公開前も空の領域を置いておく。文と同時に領域を足すと、読み上げられないことがある */
export const VoteResultSummary: FC<{
	/** 公開前は null */
	result: VoteResult | null;
	participants: Participant[];
	userId: string;
}> = ({ result, participants, userId }) => (
	<div
		id="vote-summary"
		class="vote-summary"
		role="status"
		// 改名のたびに全文が読み直されるのを防ぐ
		aria-atomic="false"
	>
		{result && (
			<Summary result={result} participants={participants} userId={userId} />
		)}
	</div>
);

const Summary: FC<{
	result: VoteResult;
	participants: Participant[];
	userId: string;
}> = ({ result, participants, userId }) => {
	const text = t.room.result;
	const { outcome, average } = result;
	const unanimous = outcome.kind === "unanimous";
	const [verdict, hint] = verdictText(outcome);
	const namesOf = (value: CardValue) =>
		participants
			.filter((p) => !p.isSpectator && p.vote === value)
			.map((p) => ({
				id: p.id,
				name: p.id === userId ? t.room.me(p.name) : p.name,
			}));

	return (
		<>
			<div class="summary-head">
				{unanimous && (
					<span class="hand-rank">
						{text.handRank(
							participants.filter((p) => !p.isSpectator).length,
						)}{" "}
					</span>
				)}
				<span class="summary-verdict">{verdict}</span>{" "}
				<span class="summary-average">
					{/* 一致した数字が結論なので、平均とは書かない */}
					{!unanimous && t.room.average}{" "}
					<strong id="vote-average">
						{average === null ? "-" : formatAverage(average)}
					</strong>
				</span>{" "}
				{result.leftBeforeReveal > 0 && (
					<span class="left-votes">
						{text.leftBeforeReveal(result.leftBeforeReveal)}{" "}
					</span>
				)}
				{hint && <span class="summary-hint">{hint}</span>}
			</div>
			{/* 画面では並べたカードで分かるので、読み上げにだけ使う */}
			{outcome.kind === "split" && (
				<ul class="visually-hidden">
					<End
						label={text.lowest}
						value={outcome.min}
						people={namesOf(outcome.min)}
					/>
					<End
						label={text.highest}
						value={outcome.max}
						people={namesOf(outcome.max)}
					/>
				</ul>
			)}
			<Counts result={result} />
		</>
	);
};

function verdictText(outcome: VoteOutcome): [verdict: string, hint?: string] {
	const text = t.room.result;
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

const End: FC<{
	label: string;
	value: CardValue;
	people: { id: string; name: string }[];
}> = ({ label, value, people }) => (
	<li>
		{label} {value}{" "}
		<span>
			{people.map(({ id, name }, i) => (
				<span key={id}>
					<bdi>{name}</bdi>
					{i < people.length - 1 && t.room.result.nameSeparator}
				</span>
			))}
		</span>
	</li>
);

const Counts: FC<{ result: VoteResult }> = ({ result }) => {
	const text = t.room.result;
	// 並べたカードを見れば分かる数は、読み上げにだけ使う
	const onTable: string[] = [];
	if (result.notVoted > 0) onTable.push(text.notVoted(result.notVoted));
	if (result.unsure > 0) onTable.push(text.picked("?", result.unsure));
	if (result.coffee > 0) onTable.push(text.picked("☕", result.coffee));
	const items: string[] = [];
	if (result.spectatorVotes > 0) {
		items.push(text.spectatorVotes(result.spectatorVotes));
	}
	return (
		<p class="summary-counts">
			{onTable.map((item) => (
				<span key={item} class="visually-hidden">
					{item}{" "}
				</span>
			))}
			{items.map((item) => (
				<span key={item}>{item} </span>
			))}
		</p>
	);
};
