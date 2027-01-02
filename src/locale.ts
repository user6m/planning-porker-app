/**
 * リクエストから表示言語を決め、選択を Cookie に覚えておく仕組み（Worker 側）。
 *
 * 優先順位は「明示的に選んだ言語 (Cookie) > ブラウザの Accept-Language > 既定 (ja)」。
 * トップページだけは、URL の `?lang=` を最優先にする。その言語のページを人に渡すためのものなので、Cookie には書かない。
 * セッション Cookie (src/session.ts) と違い、改ざんされても表示言語が変わるだけなので署名はしない。
 */
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { DEFAULT_LOCALE, isLocale, type Locale, negotiateLocale } from "./i18n";

const COOKIE_NAME = "pp_lang";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1年

/** 一度も選んでいなければ undefined */
export function savedLocale(c: Context): Locale | undefined {
	const saved = getCookie(c, COOKIE_NAME);
	return isLocale(saved) ? saved : undefined;
}

export function resolveLocale(c: Context): Locale {
	return (
		savedLocale(c) ??
		negotiateLocale(c.req.header("Accept-Language")) ??
		DEFAULT_LOCALE
	);
}

export function persistLocale(c: Context, locale: Locale): void {
	setCookie(c, COOKIE_NAME, locale, {
		httpOnly: true,
		secure: true,
		sameSite: "Lax",
		path: "/",
		maxAge: COOKIE_MAX_AGE_SECONDS,
	});
}

/**
 * 言語切り替え後の戻り先パスを検証する。サイト内の絶対パスでなければトップを返す。
 * ブラウザはURLの中のタブや改行を取り除き、"\" を "/" として扱うので、先頭が "//" かどうかだけでは
 * 外部サイトへのURLを見分けられない。これらを含むものは、どこにあっても断る。
 */
export function safeReturnPath(to: string | undefined): string {
	return to && /^\/(?!\/)[^\p{Cc}\\]*$/u.test(to) ? to : "/";
}
