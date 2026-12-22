/**
 * 手元で選んだカードと、部屋に記録された自分の票を突き合わせる。
 * 画面の選択表示は必ずここの結果に従わせ、独自に持たない (食い違うと、投票したつもりの票抜けに気づけない)。
 */
import type { CardValue } from "../types";

/** 手元で選んだカード。confirmed は、部屋にその票が記録されたのを確かめたか */
export interface Choice {
	value: CardValue;
	round: number;
	confirmed: boolean;
}

/** 画面に出す、自分の票の状況 */
export interface MyVote {
	choice: Choice | null;
	/** 公開に間に合わず、記録されなかったカード */
	missed: CardValue | null;
	/** リセットされてから、まだ選んでいないか */
	wasReset: boolean;
}

export const NO_VOTE: MyVote = { choice: null, missed: null, wasReset: false };

export interface RecordedVote {
	round: number;
	revealed: boolean;
	myVote: CardValue | null;
}

/**
 * 部屋の状態が届いたときの、新しい選択と、票を送り直すべきかを返す。
 * missed は、この状態で「間に合わなかった」と分かったカード。
 *
 * @param reconnected 接続 (再接続) してから最初に届いた状態か。
 *   切断すると部屋から自分の票が消えるので、このときだけ送り直す。
 */
export function reconcile(
	choice: Choice | null,
	{ round, revealed, myVote }: RecordedVote,
	reconnected: boolean,
): { choice: Choice | null; resend: boolean; missed: CardValue | null } {
	const recorded = myVote && { value: myVote, round, confirmed: true };
	// 切断中にリセットや公開があった場合を含む。前の回の票を次の回に入れてはいけない
	if (!choice || revealed || choice.round !== round) {
		const missed =
			choice?.confirmed === false &&
			choice.round === round &&
			choice.value !== myVote
				? choice.value
				: null;
		return { choice: recorded, resend: false, missed };
	}
	if (choice.value === myVote) {
		return { choice: recorded, resend: false, missed: null };
	}
	if (reconnected && (!choice.confirmed || myVote === null)) {
		return {
			choice: { ...choice, confirmed: false },
			resend: true,
			missed: null,
		};
	}
	// 送った票が届く前に、ほかの人の操作による状態が先に来ることがある
	return {
		choice: choice.confirmed ? recorded : choice,
		resend: false,
		missed: null,
	};
}
