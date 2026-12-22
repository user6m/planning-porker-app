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

interface HandProps {
	/** 部屋の状態がまだ届いていないときは null */
	revealed: boolean | null;
	connected: boolean;
	isSpectator: boolean;
	myVote: MyVote;
	onVote: (value: CardValue) => void;
}

function statusText({
	revealed,
	connected,
	isSpectator,
	myVote: { choice, missed, wasReset },
}: HandProps): string {
	const text = t.room.hand;
	if (revealed === null) return text.connecting;
	if (!connected) {
		if (revealed) return text.offlineRevealed;
		if (choice) return text.offlineVote(choice.value);
		return isSpectator ? "" : text.offlinePick;
	}
	if (revealed) {
		if (missed) return text.missed(missed);
		return choice ? text.locked : text.lockedNoVote;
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
	const recorded = choice?.confirmed && (connected || revealed);
	const sending =
		connected && !revealed && choice?.confirmed === false ? choice.value : null;

	return (
		<>
			<HandStatus text={statusText(props)} sending={sending} />
			{/* biome-ignore lint/a11y/useSemanticElements: fieldset は既定の枠と余白が付き、flex の並びも崩れる */}
			<div class="cards" id="cards" role="group" aria-label={t.room.hand.label}>
				{CARD_DECK.map((value) => {
					const mine = value === choice?.value;
					const classes = ["card-btn"];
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
						</button>
					);
				})}
			</div>
		</>
	);
};

const HandStatus: FC<{ text: string; sending: CardValue | null }> = ({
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
		<p id="hand-status" class="hand-status" role="status">
			{shown.current}
		</p>
	);
};
