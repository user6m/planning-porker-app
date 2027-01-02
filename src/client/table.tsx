/**
 * カードを置くテーブル。公開前は1人に1枚の席、公開後は同じカードを束ねて小さい順に並べる。
 * 結果を言葉で伝えるのは VoteResultSummary に任せる。
 */
import type { Child, FC } from "hono/jsx/dom";
import { CARD_DECK, type CardValue, type RoomState } from "../types";
import type { VoteOutcome } from "../vote-stats";
import { t } from "./locale";

type Participant = RoomState["participants"][number];

/** これより多いと、待っている人の名前を並べても読みきれない */
const MAX_WAITING_NAMES = 2;
/** 束ねて見せる枚数の上限。ポーカーの手と同じ5枚 */
const MAX_FAN = 5;
/** 同じ数字の役はマークが違うカードでできるので、1枚ずつ変える。5枚目はジョーカーの代わり */
const SUITS = ["♠", "♥", "♦", "♣", "★"];
/** そろったときに舞い上がるマークの、左端からの位置 (%) */
const SPARKS = [8, 22, 35, 48, 61, 74, 88, 15, 55, 81];

const displayName = (p: Participant, userId: string) =>
	p.id === userId ? t.room.me(p.name) : p.name;

export const Table: FC<{
	state: RoomState | null;
	outcome: VoteOutcome | null;
	/** 「?」の束を目立たせるか */
	askUnsure: boolean;
	userId: string;
	/** 公開結果のまとめ。読み上げのため、公開前も置いておく */
	summary: Child;
	/** 自分しかいないときに出す、招待の案内 */
	invite: Child;
}> = ({ state, outcome, askUnsure, userId, summary, invite }) => {
	const participants = state?.participants ?? [];
	const revealed = state?.revealed ?? false;
	const spectators = participants.filter((p) => p.isSpectator);
	const late = participants.filter(
		(p) => p.joinedAfterReveal && !p.isSpectator,
	);
	const voters = participants.filter(
		(p) => !p.joinedAfterReveal && !p.isSpectator,
	);
	const alone = state !== null && participants.length < 2 && !revealed;
	const classes = ["table"];
	const unanimous = outcome?.kind === "unanimous";
	if (unanimous) classes.push("table-match");

	return (
		<section class={classes.join(" ")}>
			{state && !revealed && !alone && <Progress voters={voters} />}
			{summary}
			{/* 部屋を作った直後にすることなので、小さい画面でも隠れない一番上に置く */}
			{alone && invite}
			<div
				id="participants"
				class={revealed ? "vote-groups" : "seats"}
				// 公開後は票の数字だけが次々に読まれてしまうので、まとめ (VoteResultSummary) に任せる
				aria-live={revealed ? "off" : "polite"}
			>
				{revealed ? (
					<VoteGroups
						voters={voters}
						outcome={outcome}
						askUnsure={askUnsure}
						userId={userId}
					/>
				) : (
					voters.map((p) => (
						<div key={p.id} class="participant">
							<div class="name">{displayName(p, userId)}</div>
							{p.hasVoted ? (
								<div class="vote-slot face-down">
									<span class="visually-hidden">{t.room.hasVoted}</span>
								</div>
							) : (
								<div class="vote-slot">{t.room.notYet}</div>
							)}
						</div>
					))
				)}
			</div>
			<Spectators spectators={spectators} userId={userId} revealed={revealed} />
			{revealed && <LateArrivals people={late} userId={userId} />}
			{unanimous && <Sparks />}
		</section>
	);
};

const Sparks: FC = () => (
	<div class="sparks" aria-hidden="true">
		{SPARKS.map((x, i) => (
			<span key={x} style={{ "--x": `${x}%`, "--order": `${i}` }}>
				{`${SUITS[i % SUITS.length]}\uFE0E`}
			</span>
		))}
	</div>
);

const Progress: FC<{ voters: Participant[] }> = ({ voters }) => {
	const waiting = voters.filter((p) => !p.hasVoted);
	if (voters.length === 0) {
		return (
			<div class="table-head">
				<p class="table-title">{t.room.result.noVoters}</p>
				<p class="table-note">{t.room.result.noVotersHint}</p>
			</div>
		);
	}
	return (
		<div class="table-head">
			<p class="table-title">
				{t.room.progress(voters.length - waiting.length, voters.length)}
			</p>
			<p class="table-note">
				{waiting.length === 0
					? t.room.everyoneVoted
					: waiting.length > MAX_WAITING_NAMES
						? t.room.waitingCount(waiting.length)
						: t.room.waitingFor}
				{waiting.length <= MAX_WAITING_NAMES &&
					waiting.map((p, i) => (
						<span key={p.id}>
							{i > 0 && t.room.result.nameSeparator}
							<bdi>{p.name}</bdi>
						</span>
					))}
			</p>
		</div>
	);
};

const VoteGroups: FC<{
	voters: Participant[];
	outcome: VoteOutcome | null;
	askUnsure: boolean;
	userId: string;
}> = ({ voters, outcome, askUnsure, userId }) => {
	const groups = CARD_DECK.map((value) => ({
		value,
		people: voters.filter((p) => p.vote === value),
	})).filter(({ people }) => people.length > 0);
	const notVoted = voters.filter((p) => p.vote === null);

	return (
		<>
			{groups.map(({ value, people }) => {
				const end = endLabel(value, outcome);
				const unsure = askUnsure && value === "?";
				return (
					<div key={value} class={groupClass(end !== undefined, unsure)}>
						<Fan
							value={value}
							count={outcome?.kind === "unanimous" ? people.length : 1}
						/>
						<div class="group-people">
							{end && <span class="end-label">{end}</span>}
							{unsure && (
								<span class="unsure-label">{t.room.hand.cardNotes["?"]}</span>
							)}
							<Names people={people} userId={userId} />
						</div>
						{people.length > 1 && (
							<span class="group-count">{t.room.people(people.length)}</span>
						)}
					</div>
				);
			})}
			{notVoted.length > 0 && (
				<div key="none" class="vote-group no-vote">
					<div class="vote-slot">-</div>
					<div class="group-people">
						<Names people={notVoted} userId={userId} />
					</div>
				</div>
			)}
		</>
	);
};

function groupClass(end: boolean, unsure: boolean) {
	if (end) return "vote-group end";
	return unsure ? "vote-group unsure" : "vote-group";
}

function endLabel(value: CardValue, outcome: VoteOutcome | null) {
	if (outcome?.kind !== "split") return undefined;
	if (value === outcome.min) return t.room.result.lowest;
	if (value === outcome.max) return t.room.result.highest;
	return undefined;
}

const Fan: FC<{ value: CardValue; count: number }> = ({ value, count }) => {
	const shown = Math.min(count, MAX_FAN);
	return (
		<div class={shown > 1 ? "fan" : "fan single"}>
			{Array.from({ length: shown }, (_, i) => (
				<div
					key={i}
					class={
						i === 1 || i === 2 ? "vote-slot face-up red" : "vote-slot face-up"
					}
					style={{
						"--tilt": `${(i - (shown - 1) / 2) * 13}deg`,
						// 数値で渡すと px が付き、時間の計算に使えなくなる
						"--order": `${i}`,
						// U+FE0E が無いと、絵文字で描かれる端末がある
						"--suit": `"${SUITS[i]}\uFE0E"`,
					}}
					// 同じ数字が枚数分だけ読まれるのを防ぐ
					aria-hidden={i > 0 ? "true" : undefined}
				>
					{value}
				</div>
			))}
		</div>
	);
};

const LeftMark: FC = () => <span class="left-mark">{t.room.left}</span>;

const Names: FC<{ people: Participant[]; userId: string }> = ({
	people,
	userId,
}) => (
	<ul class="group-names">
		{people.map((p) => (
			<li key={p.id} class="participant">
				<bdi class="name">{displayName(p, userId)}</bdi>{" "}
				{p.hasLeft && <LeftMark />}
			</li>
		))}
	</ul>
);

const Spectators: FC<{
	spectators: Participant[];
	userId: string;
	revealed: boolean;
}> = ({ spectators, userId, revealed }) => (
	// 欄ごと後から足すと、観戦者が入ったことが読み上げられない
	<div class="spectators" aria-live={revealed ? "off" : "polite"}>
		{spectators.length > 0 && (
			<>
				👀 {t.room.spectating}{" "}
				{spectators.map((p) => (
					<span key={p.id} class="participant spectator">
						<bdi class="name">{displayName(p, userId)}</bdi>
						{/* 通常の空白だと、印だけが次の行に折れて、誰のものか読み違える */}
						{p.vote !== null && `\u00A0(${p.vote})`}
						{p.hasLeft && (
							<>
								{"\u00A0"}
								<LeftMark />
							</>
						)}
						{!revealed && p.hasVoted && (
							<>
								{"\u00A0"}
								<span aria-hidden="true">✓</span>
								<span class="visually-hidden">{t.room.hasVoted}</span>
							</>
						)}
					</span>
				))}
			</>
		)}
	</div>
);

/** 公開した後に入った人。結果とは別だと分かるように、札にせず名前だけを並べる */
const LateArrivals: FC<{ people: Participant[]; userId: string }> = ({
	people,
	userId,
}) => (
	// 人が来たときに上の結果がなるべく動かないよう、いなくても場所を取っておく (style.css)
	<div class="late-arrivals">
		{people.length > 0 && (
			<div class="late-list">
				<p id="late-label" class="late-label">
					{t.room.joinedAfterReveal}
				</p>
				<ul class="late-names" aria-labelledby="late-label">
					{people.map((p) => (
						<li key={p.id} class="participant">
							<bdi class="name">{displayName(p, userId)}</bdi>
						</li>
					))}
				</ul>
			</div>
		)}
	</div>
);
