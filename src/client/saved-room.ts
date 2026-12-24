/**
 * 再読み込みしても、選んだカードと「観戦のみ」を失わないための一時保存。
 *
 * 部屋のサーバーは、接続が切れた人の票を消す。戻ったときに送り直せるよう、このタブの中だけに置く。
 * 長く残さないように、localStorage は使わない。画面を開いていない間に回が変わることもあるので、
 * 戻してよいかは reconcile (./my-vote.ts) が決める。保存する内容と期間は docs/SESSION.md を参照。
 */
import { CARD_DECK, type CardValue } from "../types";
import type { Choice } from "./my-vote";

/** DOM の型を使えないテストからも呼べるよう、使う分だけを宣言する */
type SavedStorage = {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
};

const choiceKey = (roomId: string) => `pp-vote:${roomId}`;
const spectatorKey = (roomId: string) => `pp-spectator:${roomId}`;

/** 保存できない設定のブラウザや容量切れでも、投票は続けられるようにする */
function attempt<T>(action: () => T, fallback: T): T {
	try {
		return action();
	} catch {
		return fallback;
	}
}

/** ブラウザの設定によっては、sessionStorage に触れただけで例外になる */
const tabStorage = (): SavedStorage =>
	(globalThis as unknown as { sessionStorage: SavedStorage }).sessionStorage;

function isChoice(value: unknown): value is Choice {
	const choice = value as Partial<Choice> | null;
	return (
		typeof choice === "object" &&
		choice !== null &&
		CARD_DECK.includes(choice.value as CardValue) &&
		Number.isInteger(choice.round) &&
		typeof choice.confirmed === "boolean"
	);
}

/** 前の回のカードも返す */
export function loadChoice(roomId: string, storage = tabStorage) {
	return attempt(() => {
		const saved: unknown = JSON.parse(
			storage().getItem(choiceKey(roomId)) ?? "null",
		);
		return isChoice(saved) ? saved : null;
	}, null);
}

export function saveChoice(
	roomId: string,
	choice: Choice | null,
	storage = tabStorage,
): void {
	attempt(() => {
		if (choice) {
			storage().setItem(choiceKey(roomId), JSON.stringify(choice));
		} else {
			storage().removeItem(choiceKey(roomId));
		}
	}, undefined);
}

export function loadSpectator(roomId: string, storage = tabStorage): boolean {
	return attempt(
		() => storage().getItem(spectatorKey(roomId)) === "true",
		false,
	);
}

export function saveSpectator(
	roomId: string,
	isSpectator: boolean,
	storage = tabStorage,
): void {
	attempt(() => {
		if (isSpectator) storage().setItem(spectatorKey(roomId), "true");
		else storage().removeItem(spectatorKey(roomId));
	}, undefined);
}
