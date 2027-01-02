/** 見積もりに使う標準的なカード（フィボナッチ数列 + 特殊カード） */
export const CARD_DECK = [
	"0",
	"1",
	"2",
	"3",
	"5",
	"8",
	"13",
	"?",
	"☕",
] as const;

export type CardValue = (typeof CARD_DECK)[number];

/** タイマーの長さの選択肢 (秒)。サーバーは MAX_TIMER_SEC 以下の任意の秒数を受け付ける */
export const TIMER_PRESETS_SEC = [30, 60, 120, 180, 300] as const;

export const MAX_TIMER_SEC = 60 * 60;

export interface Participant {
	id: string;
	name: string;
	/** 見積もり値。未投票は null、投票済みだが公開前は "voted" 判定にのみ使う */
	vote: CardValue | null;
	isSpectator: boolean;
	/** 公開したときに投票する側だったか。公開した後に加わった人と、公開前は undefined */
	countedAtReveal?: boolean;
	/** つないだだけで、「観戦のみ」かどうかがまだ届いていないか */
	awaitingJoin?: boolean;
	/** 公開した後に「観戦のみ」を切り替えた人の、次の回からの扱い。その回の結果が変わらないよう、リセットで反映する */
	isSpectatorNext?: boolean;
	/** 公開した後に退出したか。その回の結果が変わらないよう、リセットまで残す */
	hasLeft?: boolean;
}

/** WebSocket 経由でクライアントに送る、投票内容を隠した状態 */
export interface RoomState {
	roomId: string;
	roomName: string;
	/** 何回目の投票か。リセットのたびに増える */
	round: number;
	revealed: boolean;
	participants: Array<{
		id: string;
		name: string;
		isSpectator: boolean;
		/** 公開した後に「観戦のみ」を切り替えた人だけにある、次の回からの扱い */
		isSpectatorNext?: boolean;
		/** 公開したときに部屋にいなかったか。その回の結果には数えない */
		joinedAfterReveal: boolean;
		hasVoted: boolean;
		/** revealed が true のときのみ実際の値が入る */
		vote: CardValue | null;
		/** 公開した後に退出したか */
		hasLeft: boolean;
	}>;
	/** 投票した後、公開の前に抜けた人数。公開するまでは 0 */
	leftBeforeReveal: number;
	/** 公開したときに数えた票を、今もすべて数えているか。その記録がない版で公開した部屋では false。公開するまでは意味を持たない */
	allRevealedVotesCounted: boolean;
	/**
	 * 部屋で共有しているカウントダウン。動かしていないときは null。
	 * 端末ごとの時計のずれを避けるため終了時刻ではなく残り時間を送り、
	 * ブラウザ側は受信した時刻を起点に数える。時間切れ後も停止/リセットまでは remainingMs: 0 で残る。
	 */
	timer: { durationMs: number; remainingMs: number } | null;
}

export type ClientMessage =
	| { type: "join"; name: string; isSpectator?: boolean }
	/** round は選んだときの回。遅れて届いた票が次の回に入るのを防ぐ (古い画面からは届かない) */
	| { type: "vote"; value: CardValue; round?: number }
	| { type: "reveal" }
	| { type: "reset" }
	| { type: "rename"; name: string }
	| { type: "startTimer"; durationSec: number }
	| { type: "stopTimer" };

/**
 * サーバーから通知するエラーの種類。
 * 文言そのものではなくコードを送り、表示言語に合わせた文字列への変換は
 * ブラウザ側 (src/i18n.ts の Messages.errors) で行う。
 */
export type ErrorCode =
	| "invalid_message"
	| "vote_after_reveal"
	| "invalid_card"
	| "invalid_timer";

export type ServerMessage =
	/** myVote は受け取る本人の票。公開前の票が漏れるので、全員に同じものを送る state には入れない */
	| { type: "state"; state: RoomState; myVote: CardValue | null }
	| { type: "error"; code: ErrorCode };
