import type { FC, RefObject } from "hono/jsx/dom";
import { useLayoutEffect, useMemo, useRef, useState } from "hono/jsx/dom";
import { type RoomState, TIMER_PRESETS_SEC } from "../types";
import { voteResult } from "../vote-stats";
import { nameAfterSwitch } from "./display-name";
import { Hand } from "./hand";
import { enableLanguageSwitch } from "./language-switch";
import { t, useLocale } from "./locale";
import { RoomQrCode } from "./qr-code";
import { loadSpectator, saveSpectator } from "./saved-room";
import { Table } from "./table";
import { type ConnectionStatus, useRoomSocket } from "./use-room-socket";
import { VoteResultSummary } from "./vote-result";

const RENAME_DEBOUNCE_MS = 400;
/** 公開やリセットの直後に、続けて押した分や、ほかの人と同時に押した分で票が消えるのを防ぐ */
const ACTION_LOCK_MS = 1200;

/** ルーム画面全体。部屋の状態と自分の入力状態を持つ唯一のコンポーネント */
export const RoomApp: FC<{
	roomId: string;
	userId: string;
	initialName: string;
}> = ({ roomId, userId, initialName }) => {
	useLocale();
	const [isSpectator, setIsSpectator] = useState(() => loadSpectator(roomId));
	// 表示名の input は非制御 (再描画で IME 入力中の値を上書きしない) なので、最新値は ref で持つ
	const nameRef = useRef(initialName);
	const nameInputRef = useRef<HTMLInputElement>(null);
	const sessionNameRef = useRef(initialName);
	const spectatorRef = useRef(isSpectator);
	const renameTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
		undefined,
	);

	const displayName = () => nameRef.current.trim() || t.guestFallback;

	const { state, status, connected, myVote, vote, send } = useRoomSocket(
		roomId,
		() => ({
			type: "join",
			name: displayName(),
			isSpectator: spectatorRef.current,
		}),
	);

	const roomName = state?.roomName
		? state.roomName
		: t.room.fallbackRoomName(roomId);
	const revealed = state?.revealed ?? false;
	const result = state?.revealed ? voteResult(state.participants, state) : null;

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
		saveSpectator(roomId, checked);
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

	const me = state?.participants.find((p) => p.id === userId);

	return (
		<>
			<RoomBar
				roomId={roomId}
				roomName={roomName}
				status={status}
				myName={me?.name ?? initialName}
				initialName={initialName}
				nameInputRef={nameInputRef}
				isSpectator={isSpectator}
				onNameInput={onNameInput}
				onSpectatorChange={onSpectatorChange}
			/>
			<Table
				state={state}
				outcome={result?.outcome ?? null}
				askUnsure={Boolean(result?.askUnsure)}
				userId={userId}
				summary={
					<VoteResultSummary
						result={result}
						participants={state?.participants ?? []}
						userId={userId}
					/>
				}
				invite={
					<div class="invite">
						<p>{t.room.inviteHint}</p>
						<CopyLinkButton />
						<RoomQrCode />
					</div>
				}
			/>
			<section class="controls">
				<Hand
					revealed={state?.revealed ?? null}
					connected={connected}
					// 別のタブで参加し直すと、部屋の記録だけが変わる。票が平均に入るかは記録で決まる
					isSpectator={me?.isSpectator ?? isSpectator}
					myVote={myVote}
					onVote={vote}
				/>
				<div class="actions">
					<Timer
						timer={state?.timer ?? null}
						revealed={revealed}
						onStart={(durationSec) => send({ type: "startTimer", durationSec })}
						onStop={() => send({ type: "stopTimer" })}
					/>
					<MainAction
						revealed={revealed}
						waiting={
							state?.participants.filter((p) => !p.isSpectator && !p.hasVoted)
								.length ?? 0
						}
						hasVoters={state?.participants.some((p) => !p.isSpectator) ?? false}
						// 割れたときに目立たせると、話し合う前に票が消される
						highlightReset={result?.outcome.kind === "unanimous"}
						onReveal={onReveal}
						onReset={onReset}
					/>
				</div>
			</section>
		</>
	);
};

function statusText(status: ConnectionStatus): string {
	if (status === null) return "";
	if (status === "connected") return t.room.connected;
	if (status === "reconnecting") return t.room.reconnecting;
	return t.room.error(t.errors[status.error]);
}

/** ほかのウィンドウから戻ったときの focus では選び直さない。書き足している途中の名前が、貼り付けで消えるため */
let leftWindow = false;

function noteLeftWindow(event: FocusEvent) {
	leftWindow = document.activeElement === event.target;
}

function selectName(event: FocusEvent) {
	if (!leftWindow) (event.target as HTMLInputElement).select();
	leftWindow = false;
}

/** 名前は打つたびに送っているので、Enter では入力を終えた合図としてメニューを閉じるだけにする */
function closeMenuOnEnter(event: KeyboardEvent) {
	// 日本語の変換を確定する Enter では閉じない。Safari は isComposing が先に false になるので keyCode も見る
	if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) {
		return;
	}
	const menu = (event.target as HTMLElement).closest("details");
	if (!menu) return;
	// 止めないと、同じ Enter が次の行でフォーカスした名前のボタンも押し、また開く
	event.preventDefault();
	menu.open = false;
	menu.querySelector("summary")?.focus();
}

const RoomBar: FC<{
	roomId: string;
	roomName: string;
	status: ConnectionStatus;
	myName: string;
	initialName: string;
	nameInputRef: RefObject<HTMLInputElement | null>;
	isSpectator: boolean;
	onNameInput: (value: string) => void;
	onSpectatorChange: (checked: boolean) => void;
}> = ({
	roomId,
	roomName,
	status,
	myName,
	initialName,
	nameInputRef,
	isSpectator,
	onNameInput,
	onSpectatorChange,
}) => (
	<header class="room-bar">
		<div class="room-title">
			<a id="back-to-top" class="back-link" href="/" title={t.room.backToTop}>
				<span aria-hidden="true">←</span>
				<span class="visually-hidden">{t.room.backToTop}</span>
			</a>
			<h1 id="room-name" title={roomName}>
				{roomName}
			</h1>
		</div>
		<div class="room-tools">
			<p
				id="connection-status"
				class={status === "connected" ? "status" : "status status-alert"}
				role="status"
			>
				{statusText(status)}
			</p>
			<FirstTimeGuide />
			<div class="room-menus">
				<details class="corner-menu room-menu" id="invite-menu">
					<summary class="corner-menu-button">{t.room.invite}</summary>
					<div class="room-menu-panel">
						<p class="room-code">
							{t.room.roomCode} <code>{roomId}</code>
						</p>
						<CopyLinkButton />
						<RoomQrCode />
					</div>
				</details>
				<details class="corner-menu room-menu" id="me-menu">
					<summary
						class="corner-menu-button"
						aria-label={t.room.meMenu(myName)}
					>
						<bdi class="me-name">{myName}</bdi>
					</summary>
					<div class="room-menu-panel me">
						<label>
							{t.room.displayName}
							<input
								id="my-name"
								ref={nameInputRef}
								type="text"
								value={initialName}
								maxlength={40}
								onInput={(e) =>
									onNameInput((e.target as HTMLInputElement).value)
								}
								onFocus={selectName}
								onBlur={noteLeftWindow}
								onKeyDown={closeMenuOnEnter}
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
				</details>
			</div>
		</div>
	</header>
);

/** はじめての人への説明。open を渡すと、票や状態が届いて描き直すたびに閉じてしまうので、開閉はブラウザに任せる */
const FirstTimeGuide: FC = () => (
	<details class="corner-menu first-time" id="first-time">
		<summary>{t.room.firstTime.summary}</summary>
		<div class="room-menu-panel first-time-panel">
			{t.room.firstTime.points.map((point) => (
				<p key={point}>{point}</p>
			))}
		</div>
	</details>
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
		<button type="button" class="secondary copy-link" onClick={copy}>
			{copied ? t.room.copied : t.room.copyLink}
		</button>
	);
};

/** 公開とリセット。今できる方だけを、いつも同じ場所に出す */
const MainAction: FC<{
	revealed: boolean;
	waiting: number;
	hasVoters: boolean;
	highlightReset: boolean;
	onReveal: () => void;
	onReset: () => void;
}> = ({ revealed, waiting, hasVoters, highlightReset, onReveal, onReset }) => {
	const changedAt = useRef({ revealed, at: 0 });
	if (changedAt.current.revealed !== revealed) {
		changedAt.current = { revealed, at: Date.now() };
	}
	const [, redraw] = useState(0);
	const locked = Date.now() - changedAt.current.at < ACTION_LOCK_MS;
	useLayoutEffect(() => {
		if (!locked) return;
		const id = setTimeout(() => redraw(Date.now()), ACTION_LOCK_MS);
		return () => clearTimeout(id);
	}, [revealed]);

	const highlight = revealed ? highlightReset : hasVoters && waiting === 0;
	const early = !revealed && waiting > 0;
	return (
		<button
			id={revealed ? "reset" : "reveal"}
			type="button"
			class={highlight ? "main-action" : "main-action secondary"}
			// disabled にすると、押した直後にフォーカスが失われる
			aria-disabled={locked ? "true" : undefined}
			onClick={() => {
				if (Date.now() - changedAt.current.at < ACTION_LOCK_MS) return;
				if (revealed) onReset();
				else onReveal();
			}}
		>
			{revealed
				? t.room.reset
				: early
					? t.room.revealEarly(waiting)
					: t.room.reveal}
		</button>
	);
};

const TIMER_TICK_MS = 250;

function formatRemaining(ms: number): string {
	const totalSec = Math.ceil(ms / 1000);
	const min = Math.floor(totalSec / 60);
	const sec = totalSec % 60;
	return `${min}:${String(sec).padStart(2, "0")}`;
}

/**
 * 部屋で共有するカウントダウン。誰が開始/停止しても全員の画面に反映される。
 * `.actions` の中に置く前提で、長さの選択肢は flex-basis: 100% で操作ボタンの上の行に出す。
 */
const Timer: FC<{
	timer: RoomState["timer"];
	revealed: boolean;
	onStart: (durationSec: number) => void;
	onStop: () => void;
}> = ({ timer, revealed, onStart, onStop }) => {
	const [presetsOpen, setPresetsOpen] = useState(false);
	// 使わずに次へ進んだら閉じる。残ると、狭い画面でテーブルが縮んだままになる
	useLayoutEffect(() => {
		// 選択肢と一緒にフォーカスが消えないよう、先に開閉のボタンへ移す
		if (document.activeElement?.closest("#timer-presets")) {
			document.getElementById("timer-toggle")?.focus();
		}
		setPresetsOpen(false);
	}, [timer !== null, revealed]);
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
