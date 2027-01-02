/**
 * 公開結果のまとめ。一致したか割れたかを言葉で伝え、理由を聞く相手 (割れたら両端の人、「?」の人) を示す。
 * 全員分の一覧は Table に任せる。
 */
import { type FC, Fragment } from "hono/jsx/dom";
import type { CardValue, RoomState } from "../types";
import { formatAverage, type VoteResult } from "../vote-stats";
import { t } from "./locale";
import { type SummaryPart, summaryOrder, verdictText } from "./verdict-text";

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
	const { verdict, hints } = verdictText(result, text);
	const namesOf = (value: CardValue) =>
		participants
			.filter((p) => !p.isSpectator && p.vote === value)
			.map((p) => ({
				id: p.id,
				name: p.id === userId ? t.room.me(p.name) : p.name,
			}));
	const parts = {
		verdict: <span class="summary-verdict">{verdict}</span>,
		average: (
			<span class="summary-average">
				{/* 一致した数字が結論なので、平均とは書かない */}
				{!unanimous && t.room.average}{" "}
				<strong id="vote-average">
					{average === null ? "-" : formatAverage(average)}
				</strong>
			</span>
		),
		leftVotes: result.leftBeforeReveal > 0 && (
			<span class="left-votes">
				{text.leftBeforeReveal(result.leftBeforeReveal)}
			</span>
		),
		hint: hints.length > 0 && (
			<span class="summary-hint">
				{result.askUnsure
					? hints.map((hint) => (
							<Fragment key={hint}>
								<span class="hint-part">{hint}</span>{" "}
							</Fragment>
						))
					: hints}
			</span>
		),
	} satisfies Record<SummaryPart, unknown>;

	return (
		<>
			<div
				class={
					outcome.kind === "split"
						? "summary-head summary-split"
						: "summary-head"
				}
			>
				{unanimous && (
					<span class="hand-rank">
						{text.handRank(
							participants.filter((p) => !p.isSpectator).length,
						)}{" "}
					</span>
				)}
				{summaryOrder(outcome).map((part) => (
					<Fragment key={part}>{parts[part]} </Fragment>
				))}
			</div>
			{/* 画面では並べたカードで分かるので、読み上げにだけ使う */}
			{(outcome.kind === "split" || result.askUnsure) && (
				<ul class="visually-hidden">
					{outcome.kind === "split" && (
						<>
							<VotersOf
								label={text.lowest}
								value={outcome.min}
								people={namesOf(outcome.min)}
							/>
							<VotersOf
								label={text.highest}
								value={outcome.max}
								people={namesOf(outcome.max)}
							/>
						</>
					)}
					{result.askUnsure && (
						<VotersOf
							label={t.room.hand.cardNotes["?"]}
							value="?"
							people={namesOf("?")}
						/>
					)}
				</ul>
			)}
			<Counts result={result} />
		</>
	);
};

const VotersOf: FC<{
	label?: string;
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
	// 案内を出す回は、名前の一覧で伝わる
	if (result.unsure > 0 && !result.askUnsure)
		onTable.push(text.picked("?", result.unsure));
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
