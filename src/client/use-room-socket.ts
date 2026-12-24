import { useCallback, useLayoutEffect, useRef, useState } from "hono/jsx/dom";
import type {
	CardValue,
	ClientMessage,
	ErrorCode,
	RoomState,
	ServerMessage,
} from "../types";
import { type MyVote, NO_VOTE, reconcile } from "./my-vote";
import { type RevealWatch, watchReveal } from "./reveal-watch";
import { loadChoice, saveChoice } from "./saved-room";

/** 文言にすると表示言語の切り替えに追従できないので、描画するときに文にする */
export type ConnectionStatus =
	| "connected"
	| "reconnecting"
	| { error: ErrorCode }
	| null;

/**
 * 部屋の WebSocket 接続を管理する hook。
 *
 * - 接続直後と再接続時に `getJoinMessage()` で作った join メッセージを送る
 *   (毎レンダー ref を更新するので、常に最新の表示名/観戦フラグが使われる)。
 * - 切断されたら 500ms → 2倍 → 最大 8000ms のバックオフで再接続する (接続成功で 500ms に戻る)。
 * - 選んだカードはタブを開いている間だけ覚え、同じ回に再接続か再読み込みをしたら送り直す
 *   (./my-vote.ts、./saved-room.ts)。
 */
export function useRoomSocket(
	roomId: string,
	getJoinMessage: () => ClientMessage,
) {
	const [state, setState] = useState<RoomState | null>(null);
	const [status, setStatus] = useState<ConnectionStatus>(null);
	const [connected, setConnected] = useState(false);
	const [myVote, setMyVote] = useState<MyVote>(() => ({
		...NO_VOTE,
		choice: loadChoice(roomId),
	}));
	// 届いた状態と突き合わせるのは描画の外なので、最新値を ref で持つ
	const myVoteRef = useRef<MyVote>(myVote);
	const revealWatchRef = useRef<RevealWatch | null>(null);
	const [revealWatch, setRevealWatch] = useState<RevealWatch | null>(null);
	const roundRef = useRef<number | null>(null);
	const socketRef = useRef<WebSocket | null>(null);
	const joinRef = useRef(getJoinMessage);
	joinRef.current = getJoinMessage;

	const send = useCallback((message: ClientMessage) => {
		const socket = socketRef.current;
		if (socket && socket.readyState === WebSocket.OPEN) {
			socket.send(JSON.stringify(message));
		}
	}, []);

	const updateMyVote = useCallback((next: MyVote) => {
		myVoteRef.current = next;
		setMyVote(next);
	}, []);

	/** 切断中に選んだカードも覚えておき、つながったときに送る */
	const vote = useCallback(
		(value: CardValue) => {
			const round = roundRef.current;
			if (round === null) return;
			const choice = { value, round, confirmed: false };
			updateMyVote({ ...NO_VOTE, choice });
			saveChoice(roomId, choice);
			send({ type: "vote", value, round });
		},
		[roomId, send, updateMyVote],
	);

	// useEffect は requestAnimationFrame 経由で遅延実行され、バックグラウンドタブでは止まってしまう。
	// 画面を開いた直後に同期で接続するため useLayoutEffect を使う。
	useLayoutEffect(() => {
		let disposed = false;
		let reconnectDelayMs = 500;
		let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

		const connect = () => {
			const protocol = location.protocol === "https:" ? "wss" : "ws";
			const socket = new WebSocket(
				`${protocol}://${location.host}/rooms/${roomId}/ws`,
			);
			socketRef.current = socket;
			let firstState = true;

			socket.addEventListener("open", () => {
				reconnectDelayMs = 500;
				setStatus("connected");
				setConnected(true);
				send(joinRef.current());
			});

			socket.addEventListener("message", (event) => {
				const message = JSON.parse(String(event.data)) as ServerMessage;
				if (message.type === "state") {
					setState(message.state);
					const { round, revealed } = message.state;
					const previous = myVoteRef.current;
					const { choice, resend, missed } = reconcile(
						previous.choice,
						{ round, revealed, myVote: message.myVote },
						firstState,
					);
					revealWatchRef.current = watchReveal(
						revealWatchRef.current,
						message.state,
						firstState,
					);
					setRevealWatch(revealWatchRef.current);
					firstState = false;
					const newRound =
						roundRef.current !== null && roundRef.current !== round;
					roundRef.current = round;
					updateMyVote({
						choice,
						missed: missed ?? (revealed && !newRound ? previous.missed : null),
						wasReset: !revealed && !choice && (newRound || previous.wasReset),
					});
					// 公開後は送り直せないので、残しておく理由がない
					saveChoice(roomId, revealed ? null : choice);
					if (choice && resend) {
						send({ type: "vote", value: choice.value, round });
					}
				} else if (message.code !== "vote_after_reveal") {
					// 公開に間に合わなかったことは、手札のそばの文で伝える
					setStatus({ error: message.code });
				}
			});

			socket.addEventListener("close", () => {
				if (disposed) return;
				setStatus("reconnecting");
				setConnected(false);
				reconnectTimer = setTimeout(connect, reconnectDelayMs);
				reconnectDelayMs = Math.min(reconnectDelayMs * 2, 8000);
			});

			socket.addEventListener("error", () => {
				socket.close();
			});
		};

		connect();

		return () => {
			disposed = true;
			clearTimeout(reconnectTimer);
			socketRef.current?.close();
		};
	}, [roomId, send, updateMyVote]);

	return { state, status, connected, myVote, revealWatch, vote, send };
}
