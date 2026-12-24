import type { Child, FC, RefObject } from "hono/jsx/dom";
import { useLayoutEffect, useMemo, useRef, useState } from "hono/jsx/dom";
import { type RoomState, TIMER_PRESETS_SEC } from "../types";
import { nameAfterSwitch } from "./display-name";
import { Hand } from "./hand";
import { enableLanguageSwitch } from "./language-switch";
import { t, useLocale } from "./locale";
import { RoomQrCode } from "./qr-code";
import { type ConnectionStatus, useRoomSocket } from "./use-room-socket";
import { VoteResultSummary } from "./vote-result";

const RENAME_DEBOUNCE_MS = 400;

type Participant = RoomState["participants"][number];

/** ルーム画面全体。部屋の状態と自分の入力状態を持つ唯一のコンポーネント */
export const RoomApp: FC<{
	roomId: string;
	userId: string;
	initialName: string;
}> = ({ roomId, userId, initialName }) => {
	useLocale();
	const [isSpectator, setIsSpectator] = useState(false);
	// 表示名の input は非制御 (再描画で IME 入力中の値を上書きしない) なので、最新値は ref で持つ
	const nameRef = useRef(initialName);
	const nameInputRef = useRef<HTMLInputElement>(null);
	const sessionNameRef = useRef(initialName);
	const spectatorRef = useRef(false);
	const renameTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
		undefined,
	);

	const displayName = () => nameRef.current.trim() || t.guestFallback;

	const { state, status, connected, myVote, revealWatch, vote, send } =
		useRoomSocket(roomId, () => ({
			type: "join",
			name: displayName(),
			isSpectator: spectatorRef.current,
		}));

	const roomName = state?.roomName
		? state.roomName
		: t.room.fallbackRoomName(roomId);
	// 最初の state が届くまではリセットボタンを有効のままにしておく (従来の挙動と同じ)
	const resetDisabled = state ? !state.revealed : false;

	const onReveal = () => send({ type: "reveal" });
	const onReset = () => send({ type: "reset" });
	const onNameInput = (value: string) => {
		nameRef.current = value;
		clearTimeout(renameTimer.current);
		renameTimer.current = setTimeout(() => {
			send({ type: "rename", name: displayName() });
		}, RENAME_DEBOUNCE_MS);
	};
	const onSpectatorChange = (checked: boolean) => {
		// setState はマイクロタスクでまとめて反映されるため、送信にはイベントの値をそのまま使う
		spectatorRef.current = checked;
		setIsSpectator(checked);
		send({ type: "join", name: displayName(), isSpectator: checked });
	};

	useLayoutEffect(
		() =>
			enableLanguageSwitch((sessionName) => {
				const name = nameAfterSwitch(
					nameRef.current,
					sessionNameRef.current,
					sessionName,
				);
				sessionNameRef.current = sessionName;
				if (name !== nameRef.current) {
					nameRef.current = name;
					if (nameInputRef.current) nameInputRef.current.value = name;
				}
				// 名前を空にしている人の「ゲスト」も訳すため、入力欄が変わらなくても送る
				send({ type: "rename", name: displayName() });
			}),
		[send],
	);

	// 別のタブで参加し直すと、部屋の記録だけが変わる。票が平均に入るかは記録で決まる
	const recordedSpectator = state?.participants.find(
		(p) => p.id === userId,
	)?.isSpectator;

	return (
		<>
			<RoomHeader
				roomId={roomId}
				roomName={roomName}
				initialName={initialName}
				nameInputRef={nameInputRef}
				isSpectator={isSpectator}
				onNameInput={onNameInput}
				onSpectatorChange={onSpectatorChange}
			/>
			<Participants
				participants={state?.participants ?? []}
				revealed={state?.revealed ?? false}
				userId={userId}
			/>
			<VoteResultSummary
				state={state}
				revealWatch={revealWatch}
				userId={userId}
			/>
			<section class="controls">
				<Hand
					revealed={state?.revealed ?? null}
					connected={connected}
					isSpectator={recordedSpectator ?? isSpectator}
					myVote={myVote}
					onVote={vote}
				/>
				<Actions
					revealed={state?.revealed ?? false}
					resetDisabled={resetDisabled}
					onReveal={onReveal}
					onReset={onReset}
				>
					<Timer
						timer={state?.timer ?? null}
						onStart={(durationSec) => send({ type: "startTimer", durationSec })}
						onStop={() => send({ type: "stopTimer" })}
					/>
				</Actions>
			</section>
			<p id="connection-status" class="status" role="status">
				{statusText(status)}
			</p>
		</>
	);
};

function statusText(status: ConnectionStatus): string {
	if (status === null) return "";
	if (status === "connected") return t.room.connected;
	if (status === "reconnecting") return t.room.reconnecting;
	return t.room.error(t.errors[status.error]);
}

const RoomHeader: FC<{
	roomId: string;
	roomName: string;
	initialName: string;
	nameInputRef: RefObject<HTMLInputElement | null>;
	isSpectator: boolean;
	onNameInput: (value: string) => void;
	onSpectatorChange: (checked: boolean) => void;
}> = ({
	roomId,
	roomName,
	initialName,
	nameInputRef,
	isSpectator,
	onNameInput,
	onSpectatorChange,
}) => (
	<header class="room-header">
		<div>
			<a id="back-to-top" class="back-link" href="/">
				{t.room.backToTop}
			</a>
			<h1 id="room-name">{roomName}</h1>
			<div class="room-code">
				<span>
					{t.room.roomCode} <code>{roomId}</code>
				</span>
				<CopyLinkButton />
			</div>
			<details class="qr-toggle">
				<summary>{t.room.qrToggle}</summary>
				<RoomQrCode />
			</details>
		</div>
		<div class="header-side">
			<div class="me">
				<label>
					{t.room.displayName}
					<input
						id="my-name"
						ref={nameInputRef}
						type="text"
						value={initialName}
						maxlength={40}
						onInput={(e) => onNameInput((e.target as HTMLInputElement).value)}
					/>
				</label>
				<label class="spectator-toggle">
					<input
						id="spectator"
						type="checkbox"
						checked={isSpectator}
						onChange={(e) =>
							onSpectatorChange((e.target as HTMLInputElement).checked)
						}
					/>
					{t.room.spectatorOnly}
				</label>
			</div>
		</div>
	</header>
);

const COPY_FEEDBACK_MS = 1500;

const CopyLinkButton: FC = () => {
	const [copied, setCopied] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(location.href);
			setCopied(true);
			clearTimeout(timer.current);
			timer.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
		} catch {
			// クリップボードAPIが使えない環境ではユーザーにURLを手動で伝える
			window.prompt(t.room.sharePrompt, location.href);
		}
	};

	return (
		<button id="copy-link" type="button" class="secondary" onClick={copy}>
			{copied ? t.room.copied : t.room.copyLink}
		</button>
	);
};

const Participants: FC<{
	participants: Participant[];
	revealed: boolean;
	userId: string;
}> = ({ participants, revealed, userId }) => (
	<section
		class="participants"
		id="participants"
		// 公開後は票の数字だけが次々に読まれてしまうので、まとめ (VoteResultSummary) に任せる
		aria-live={revealed ? "off" : "polite"}
	>
		{participants.map((p) => (
			<ParticipantCard
				key={p.id}
				participant={p}
				revealed={revealed}
				isMe={p.id === userId}
			/>
		))}
	</section>
);

const ParticipantCard: FC<{
	participant: Participant;
	revealed: boolean;
	isMe: boolean;
}> = ({ participant: p, revealed, isMe }) => {
	const classes = ["participant"];
	if (p.isSpectator) classes.push("spectator");

	return (
		<div class={classes.join(" ")}>
			<div class="name">{isMe ? t.room.me(p.name) : p.name}</div>
			<VoteSlot participant={p} revealed={revealed} />
		</div>
	);
};

const VoteSlot: FC<{ participant: Participant; revealed: boolean }> = ({
	participant: p,
	revealed,
}) => {
	if (!revealed) {
		return p.hasVoted ? (
			<div class="vote-slot face-down">
				<span class="visually-hidden">{t.room.hasVoted}</span>
			</div>
		) : (
			<div class="vote-slot"></div>
		);
	}
	// 観戦者の票は数えないので、表を向けたカードにはしない
	if (p.isSpectator) return <div class="vote-slot">👀 {p.vote ?? ""}</div>;
	if (p.vote === null) return <div class="vote-slot">-</div>;
	return <div class="vote-slot face-up">{p.vote}</div>;
};

const Actions: FC<{
	revealed: boolean;
	resetDisabled: boolean;
	onReveal: () => void;
	onReset: () => void;
	children?: Child;
}> = ({ revealed, resetDisabled, onReveal, onReset, children }) => (
	<div class="actions">
		<button
			id="reveal"
			type="button"
			class={revealed ? "secondary" : ""}
			onClick={onReveal}
		>
			{t.room.reveal}
		</button>
		<button
			id="reset"
			type="button"
			class={revealed ? "" : "secondary"}
			disabled={resetDisabled}
			onClick={onReset}
		>
			{t.room.reset}
		</button>
		{children}
	</div>
);

const TIMER_TICK_MS = 250;

function formatRemaining(ms: number): string {
	const totalSec = Math.ceil(ms / 1000);
	const min = Math.floor(totalSec / 60);
	const sec = totalSec % 60;
	return `${min}:${String(sec).padStart(2, "0")}`;
}

/**
 * 部屋で共有するカウントダウン。誰が開始/停止しても全員の画面に反映される。
 * `.actions` の中に置く前提で、長さの選択肢は flex-basis: 100% で操作ボタンの下の行に折り返す。
 */
const Timer: FC<{
	timer: RoomState["timer"];
	onStart: (durationSec: number) => void;
	onStop: () => void;
}> = ({ timer, onStart, onStop }) => {
	const [presetsOpen, setPresetsOpen] = useState(false);
	// state が届くたびに timer は新しいオブジェクトになるので、受信した時点を起点に終了時刻を取り直す
	const endsAt = useMemo(
		() => (timer ? Date.now() + timer.remainingMs : null),
		[timer],
	);
	const [now, setNow] = useState(Date.now());

	// useEffect はバックグラウンドタブで実行されず、戻ってくるまで表示が止まるので useLayoutEffect を使う
	useLayoutEffect(() => {
		setNow(Date.now());
		if (endsAt === null) return;
		const id = setInterval(() => {
			const current = Date.now();
			setNow(current);
			if (current >= endsAt) clearInterval(id);
		}, TIMER_TICK_MS);
		return () => clearInterval(id);
	}, [endsAt]);

	if (endsAt === null) {
		return (
			<>
				<button
					id="timer-toggle"
					type="button"
					class="secondary timer timer-toggle"
					aria-expanded={presetsOpen}
					aria-controls="timer-presets"
					onClick={() => setPresetsOpen(!presetsOpen)}
				>
					<span aria-hidden="true">⏱</span> {t.room.timerLabel}
				</button>
				{presetsOpen && (
					<div id="timer-presets" class="timer-presets">
						{TIMER_PRESETS_SEC.map((sec) => (
							<button
								key={sec}
								type="button"
								class="secondary"
								onClick={() => {
									setPresetsOpen(false);
									onStart(sec);
								}}
							>
								{t.room.timerDuration(sec)}
							</button>
						))}
					</div>
				)}
			</>
		);
	}

	const remainingMs = Math.max(0, endsAt - now);
	const timeUp = remainingMs === 0;
	return (
		<div class={timeUp ? "timer timer-running time-up" : "timer timer-running"}>
			{/* 「時間切れ」の文言だと幅が広がって行が折り返すので、見た目は赤い 0:00 にして文言は読み上げ用に回す */}
			<output
				id="timer-display"
				class="timer-display"
				aria-label={timeUp ? t.room.timeUp : undefined}
				title={timeUp ? t.room.timeUp : undefined}
			>
				<span aria-hidden="true">⏱</span> {formatRemaining(remainingMs)}
			</output>
			<button
				id="timer-stop"
				type="button"
				class="timer-stop"
				aria-label={t.room.stopTimer}
				title={t.room.stopTimer}
				onClick={onStop}
			>
				✕
			</button>
		</div>
	);
};
