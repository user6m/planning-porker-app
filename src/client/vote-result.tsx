/**
 * 公開結果のまとめ。一致したか割れたかを言葉で伝え、割れたら理由を聞く相手 (両端の人) を示す。
 * 全員分の一覧は参加者欄に任せる。
 */
import type { FC } from "hono/jsx/dom";
import { useRef } from "hono/jsx/dom";
import type { CardValue, RoomState } from "../types";
import {
	countLostVotes,
	formatAverage,
	type VoteOutcome,
	type VoteResult,
	voteResult,
	voterIds,
} from "../vote-stats";
import { t } from "./locale";

type Participant = RoomState["participants"][number];

/**
 * 公開を見届けたか (見ていなければ null) と、その後に抜けた票の数。
 * 退出した人の名前と票は残さず、公開時に投票していた人のidだけを画面が覚える。
 */
function useLostVotes(state: RoomState | null): number | null {
	const openRound = useRef<number | null>(null);
	const atReveal = useRef<{ round: number; voterIds: string[] } | null>(null);
	if (!state) return null;
	const { round, revealed, participants } = state;
	if (!revealed) {
		openRound.current = round;
		return null;
	}
	if (openRound.current !== round) return null;
	if (atReveal.current?.round !== round) {
		atReveal.current = { round, voterIds: voterIds(participants) };
	}
	return countLostVotes(atReveal.current.voterIds, participants);
}

/** 公開前も空の領域を置いておく。文と同時に領域を足すと、読み上げられないことがある */
export const VoteResultSummary: FC<{
	state: RoomState | null;
	userId: string;
}> = ({ state, userId }) => {
	const lostVotes = useLostVotes(state);
	return (
		<section
			id="vote-summary"
			class="vote-summary"
			role="status"
			// 改名のたびに全文が読み直されるのを防ぐ
			aria-atomic="false"
		>
			{state?.revealed && (
				<Summary
					result={voteResult(state.participants, lostVotes)}
					participants={state.participants}
					userId={userId}
				/>
			)}
		</section>
	);
};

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
			<div class={unanimous ? "summary-head unanimous" : "summary-head"}>
				<span class="summary-verdict">
					{verdict}
					{unanimous && <span class="summary-card">{outcome.value}</span>}
				</span>{" "}
				<span class="summary-average">
					{t.room.average}{" "}
					<strong id="vote-average">
						{average === null ? "-" : formatAverage(average)}
					</strong>
				</span>
				{hint && <span class="summary-hint">{hint}</span>}
			</div>
			{outcome.kind === "split" && (
				<ul class="summary-ends">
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
		<span class="visually-hidden">{label} </span>
		<span class="summary-card">{value}</span>{" "}
		<span class="summary-names">
			{people.map(({ id, name }, i) => (
				<span key={id}>
					{name}
					{i < people.length - 1 && t.room.result.nameSeparator}
				</span>
			))}
		</span>
	</li>
);

const Counts: FC<{ result: VoteResult }> = ({ result }) => {
	const text = t.room.result;
	const items: string[] = [];
	if (result.notVoted > 0) items.push(text.notVoted(result.notVoted));
	if (result.unsure > 0) items.push(text.picked("?", result.unsure));
	if (result.coffee > 0) items.push(text.picked("☕", result.coffee));
	if (result.spectatorVotes > 0) {
		items.push(text.spectatorVotes(result.spectatorVotes));
	}
	if (result.lostVotes > 0) items.push(text.lostVotes(result.lostVotes));
	if (items.length === 0) return null;
	return (
		<p class="summary-counts">
			{items.map((item) => (
				<span key={item}>{item} </span>
			))}
		</p>
	);
};
