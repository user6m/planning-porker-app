// ブラウザ側の表示言語。
// 最初はサーバーが <html lang> に出力した言語を採用する
// (言語の決定・保存は Worker 側の src/locale.ts が Cookie を使って行う)。
// 部屋の中では、開き直さずに切り替わる (./language-switch.ts)。
import { useLayoutEffect, useState } from "hono/jsx/dom";
import { DEFAULT_LOCALE, isLocale, type Messages, messagesFor } from "../i18n";

function messagesOfDocument(): Messages {
	const { lang } = document.documentElement;
	return messagesFor(isLocale(lang) ? lang : DEFAULT_LOCALE);
}

/**
 * 画面に出す文言。`t.room.reveal` のように参照する。
 * 途中で入れ替わるので、描画の外で取り出した文を定数や state に持たないこと。
 */
export let t = messagesOfDocument();

const listeners = new Set<() => void>();

/** <html lang> を変えた後に呼ぶ。文言を入れ替え、useLocale を使う画面を描き直す */
export function reloadLocale(): void {
	t = messagesOfDocument();
	for (const listener of listeners) listener();
}

/** 表示言語が変わったら描き直す。`t` を使う画面の、いちばん外側のコンポーネントで呼ぶ */
export function useLocale(): void {
	const [, setMessages] = useState(t);
	useLayoutEffect(() => {
		const listener = () => setMessages(t);
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	}, []);
}
