/**
 * 手札と、その状態を伝える文。
 * 塗りは部屋に記録された票、破線はまだ記録されていない票を表す。押しただけで塗らないこと。
 */
import type { FC } from "hono/jsx/dom";
import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import { CARD_DECK, type CardValue } from "../types";
import { t } from "./locale";
import type { MyVote } from "./my-vote";

/** これより早く記録された票では「送信しています」を出さない (文がちらつくため) */
const SENDING_NOTICE_MS = 1000;

/** 配列は、狭い画面で1文ずつ改行する文 */
type StatusText = string | readonly string[];

interface HandProps {
	/** 部屋の状態がまだ届いていないときは null */
	revealed: boolean | null;
	connected: boolean;
	isSpectator: boolean;
	/** 公開した後に「観戦のみ」へ切り替え、次の回から観戦するか */
	spectatingNext: boolean;
	myVote: MyVote;
	onVote: (value: CardValue) => void;
}

function statusText({
	revealed,
	connected,
	isSpectator,
	spectatingNext,
	myVote: { choice, missed, wasReset },
}: HandProps): StatusText {
	const text = t.room.hand;
	if (revealed === null) return text.connecting;
	if (!connected) {
		if (revealed) return text.offlineRevealed;
		if (choice) return text.offlineVote(choice.value);
		return isSpectator ? "" : text.offlinePick;
	}
	if (revealed) {
		if (spectatingNext) {
			return choice
				? text.lockedSpectatingNext(choice.value)
				: t.room.spectatingNext;
		}
		if (missed) return text.missed(missed);
		return choice ? text.locked(choice.value) : text.lockedNoVote;
	}
	if (choice) {
		if (!choice.confirmed) return text.sending(choice.value);
		return isSpectator
			? text.votedSpectating(choice.value)
			: text.voted(choice.value);
	}
	if (isSpectator) return "";
	return wasReset ? text.afterReset : text.pick;
}

export const Hand: FC<HandProps> = (props) => {
	const { revealed, connected, myVote, onVote } = props;
	const { choice } = myVote;
	const locked = revealed !== false;
	const recorded = choice?.confirmed && connected;
	const sending =
		connected && choice?.confirmed === false ? choice.value : null;

	// 公開すると手札を畳むので、押していたカードごとフォーカスが失われる。消える前に覚えておき、文に移す
	const wasLocked = useRef(locked);
	const moveFocus = useRef(false);
	if (locked && !wasLocked.current) {
		moveFocus.current =
			document.activeElement?.closest("#cards") !== null &&
			document.activeElement !== null;
	}
	wasLocked.current = locked;
	useLayoutEffect(() => {
		if (!moveFocus.current) return;
		moveFocus.current = false;
		document.getElementById("hand-status")?.focus();
	}, [locked]);

	return (
		<>
			{/* 公開の前後で同じ要素を使い回す。作り直すと、文の変化が読まれず、フォーカスも失われる */}
			<div class={revealed ? "hand-line my-result" : "hand-line"}>
				{revealed && choice && (
					<span key="card" class="my-card" aria-hidden="true">
						{choice.value}
					</span>
				)}
				<HandStatus
					key="status"
					text={statusText(props)}
					sending={revealed ? null : sending}
				/>
			</div>
			{!revealed && (
				// biome-ignore lint/a11y/useSemanticElements: fieldset は既定の枠と余白が付き、flex の並びも崩れる
				<div
					class="cards"
					id="cards"
					role="group"
					aria-label={t.room.hand.label}
				>
					{CARD_DECK.map((value) => {
						const mine = value === choice?.value;
						const note = t.room.hand.cardNotes[value];
						const classes = ["card-btn"];
						if (note) classes.push("card-word");
						if (mine) classes.push(recorded ? "recorded" : "pending");
						return (
							<button
								key={value}
								type="button"
								class={classes.join(" ")}
								aria-pressed={mine && recorded ? "true" : "false"}
								// disabled にすると、公開の瞬間にフォーカスが失われ、選べない理由も読まれない
								aria-disabled={locked ? "true" : undefined}
								aria-describedby="hand-status"
								onClick={() => {
									if (!locked) onVote(value);
								}}
							>
								{mine && recorded && (
									<span class="card-mark" aria-hidden="true">
										✓
									</span>
								)}
								{value}
								{note && <span class="card-note">{note}</span>}
							</button>
						);
					})}
				</div>
			)}
		</>
	);
};

const HandStatus: FC<{ text: StatusText; sending: CardValue | null }> = ({
	text,
	sending,
}) => {
	const [slow, setSlow] = useState(false);
	const shown = useRef(text);
	if (sending === null || slow) shown.current = text;

	useLayoutEffect(() => {
		setSlow(false);
		if (sending === null) return;
		const id = setTimeout(() => setSlow(true), SENDING_NOTICE_MS);
		return () => clearTimeout(id);
	}, [sending]);

	return (
		<p id="hand-status" class="hand-status" role="status" tabindex={-1}>
			{typeof shown.current === "string"
				? shown.current
				: shown.current.map((sentence) => (
						<span key={sentence} class="hand-sentence">
							{sentence}
						</span>
					))}
		</p>
	);
};
