/**
 * 部屋の画面で、開き直さずに表示言語を切り替える。
 * 開き直すと WebSocket が切れて部屋から退出したことになり、自分の票が消えるため。
 *
 * サーバーが描画する部分 (題名、言語メニュー、デモ版の表示) は、新しい言語のページを
 * 取り寄せて差し替える。
 */
import { reloadLocale } from "./locale";

const TIMEOUT_MS = 10_000;

/** サーバーが描画し、言語によって中身が変わる要素 */
const SERVER_RENDERED = ["#lang-menu", ".demo-badge", ".demo-notice"];

/** @param onSwitch 切り替えた後に、サーバーが決めた表示名を渡して呼ぶ */
export function enableLanguageSwitch(
	onSwitch: (sessionName: string) => void,
): () => void {
	let switching = false;

	const switchTo = async (href: string) => {
		switching = true;
		try {
			const page = await fetchPage(href);
			const sessionName =
				page?.querySelector<HTMLElement>(".page-room")?.dataset.userName;
			if (!page || !sessionName) {
				location.assign(href);
				return;
			}
			applyPage(page);
			onSwitch(sessionName);
		} catch {
			// 通信できないときにページを移ると、選んだカードごと画面を失う。
			// メニューは開いたままなので、つながってから選び直せる
		} finally {
			switching = false;
		}
	};

	const onClick = (event: MouseEvent) => {
		const link =
			event.target instanceof Element &&
			event.target.closest<HTMLAnchorElement>("#lang-menu a");
		// 修飾キー付きのクリックは、新しいタブで開くなどのブラウザの動作に任せる
		if (
			!link ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		)
			return;
		event.preventDefault();
		if (!switching) switchTo(link.href);
	};

	document.addEventListener("click", onClick);
	return () => document.removeEventListener("click", onClick);
}

/** 通信できなければ例外を投げ、サーバーがエラーを返したら null を返す */
async function fetchPage(href: string): Promise<Document | null> {
	const res = await fetch(href, { signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!res.ok) return null;
	return new DOMParser().parseFromString(await res.text(), "text/html");
}

function applyPage(page: Document): void {
	document.documentElement.lang = page.documentElement.lang;
	document.title = page.title;
	for (const selector of SERVER_RENDERED) {
		const next = page.querySelector(selector);
		if (next) document.querySelector(selector)?.replaceWith(next);
	}
	reloadLocale();
	// 押したリンクごと差し替わり、フォーカスが失われるので、メニューのボタンに戻す
	document.querySelector<HTMLElement>("#lang-menu summary")?.focus();
}
