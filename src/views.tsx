// サーバーサイドで返す HTML。hono/jsx の関数コンポーネントで組み立てる。
//
// - ブラウザ側 (src/client/) は hono/jsx/dom を使う別世界なので、ここから import しない (逆も同様)。
// - hono/jsx は <script> の中身も含めて、文字列の子要素をすべて HTML エスケープする。
//   生の HTML/JS を出力したいときは hono/html の html`` / raw() を子要素として渡す。
// - 属性名は class / for / maxlength など HTML ネイティブの名前で書く (hono/jsx の型はそちらが正)。
// - 画面に出す文言は直書きせず src/i18n.ts の Messages から取る (日本語/英語の切り替えに対応するため)。
import { html } from "hono/html";
import type { Child, FC, PropsWithChildren } from "hono/jsx";
import pkg from "../package.json";
import {
	LINK_PREVIEW_IMAGE_ALT,
	LINK_PREVIEWS,
	LOCALES,
	type Locale,
	messagesFor,
} from "./i18n";
import { RECENT_ROOM_DAYS, type RecentRoom } from "./recent-rooms";
import type { UserSession } from "./session";
import type { DailyUsage } from "./usage-stats";

const PRODUCTION_URL = "https://point-flush.te0.workers.dev/";

// FOUC 防止: CSS が読み込まれる前に保存済みテーマを適用する (corner-controls.js より前に同期実行される)。
// html`` に ${} を使っていないので中身はエスケープされずそのまま出力される。
const THEME_INIT_SCRIPT = html`<script>(() => { const theme = localStorage.getItem("pp-theme"); if (theme === "dark" || theme === "light") { document.documentElement.dataset.theme = theme; } })();</script>`;

// 言語の切り替えはサーバー側の描画結果ごと変わるため、Cookie に記録して描画し直す
// (/lang/:locale へのリンク → 元のページへリダイレクト)。部屋の中では、ブラウザ側がこのリンクを
// 取り寄せて文言だけを差し替える (src/client/language-switch.ts)。JS が無くても開閉・切り替えできるよう <details> で組む。
const LangMenu: FC<{ locale: Locale; path: string }> = ({ locale, path }) => {
	const t = messagesFor(locale);
	return (
		<details id="lang-menu" class="corner-menu">
			<summary
				class="corner-menu-button lang-menu-button"
				aria-label={`${t.langMenuLabel}: ${t.langName}`}
				title={t.langMenuLabel}
			>
				<span aria-hidden="true">🌐</span>
				{t.langName}
			</summary>
			<ul class="corner-menu-list">
				{LOCALES.map((option) => (
					<li>
						<a
							href={`/lang/${option}?to=${encodeURIComponent(path)}`}
							hreflang={option}
							lang={option}
							aria-current={option === locale ? "true" : undefined}
						>
							{messagesFor(option).langName}
						</a>
					</li>
				))}
			</ul>
		</details>
	);
};

/**
 * チャットなどにリンクを貼ったときの見え方。
 * 誰でも読めるので、部屋の名前やコード、参加者の名前を入れない。
 */
const LinkPreviewTags: FC<{ kind: "home" | "room"; origin: string }> = ({
	kind,
	origin,
}) => {
	const { title, description } = LINK_PREVIEWS[kind];
	return (
		<>
			<meta name="description" content={description} />
			<meta property="og:type" content="website" />
			<meta property="og:site_name" content={LINK_PREVIEWS.home.title} />
			<meta property="og:title" content={title} />
			<meta property="og:description" content={description} />
			{/* 相対パスの画像は、読み込まないサービスがある */}
			<meta property="og:image" content={`${origin}/link-preview.png`} />
			<meta property="og:image:width" content="1200" />
			<meta property="og:image:height" content="630" />
			<meta property="og:image:alt" content={LINK_PREVIEW_IMAGE_ALT} />
			<meta name="twitter:card" content="summary_large_image" />
		</>
	);
};

const Layout: FC<
	PropsWithChildren<{
		title: string;
		locale: Locale;
		path: string;
		demo: boolean;
		preview: "home" | "room";
		origin: string;
	}>
> = ({ title, locale, path, demo, preview, origin, children }) => {
	const t = messagesFor(locale);
	return (
		<html lang={t.htmlLang}>
			<head>
				<meta charset="UTF-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1.0" />
				<title>{title}</title>
				<LinkPreviewTags kind={preview} origin={origin} />
				{/* sizes が無いと、SVG に対応したブラウザでも .ico が選ばれることがある */}
				<link rel="icon" href="/favicon.ico" sizes="32x32" />
				<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
				<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
				<link rel="stylesheet" href="/style.css" />
				{THEME_INIT_SCRIPT}
			</head>
			<body>
				{demo ? (
					<>
						<p class="demo-badge">{t.demoBadge(pkg.version)}</p>
						<p class="demo-notice">
							{t.demoNotice} <a href={PRODUCTION_URL}>{t.demoProductionLink}</a>
						</p>
					</>
				) : null}
				<div class="corner-controls">
					<LangMenu locale={locale} path={path} />
					{/* corner-controls.js の ThemeMenu がこの中身を置き換える。中のボタンは JS 実行前の見た目用 */}
					<div id="theme-menu-root">
						<button
							class="corner-menu-button theme-menu-button"
							type="button"
							aria-label={t.themeMenuLabel}
						></button>
					</div>
				</div>
				{children}
				<footer class="app-footer">v{pkg.version}</footer>
				{/* async を付けないこと: async 付きの <script src> は hono/jsx が <head> に巻き上げる */}
				<script type="module" src="/corner-controls.js"></script>
			</body>
		</html>
	);
};

// hono/jsx は DOCTYPE を出力しないので、公式ドキュメントどおり html`` でラップして付ける
function page(
	locale: Locale,
	demo: boolean,
	origin: string,
	preview: "home" | "room",
	path: string,
	title: string,
	body: Child,
) {
	return html`<!doctype html>${(
		<Layout
			title={title}
			locale={locale}
			path={path}
			demo={demo}
			preview={preview}
			origin={origin}
		>
			{body}
		</Layout>
	)}`;
}

/** 名称の由来の「フラッシュ」（同じマークが5枚そろう手）。数字は手札にあるもの */
const FLUSH_HAND = [1, 2, 3, 5, 8];

const RecentRooms: FC<{ locale: Locale; rooms: RecentRoom[] }> = ({
	locale,
	rooms,
}) => {
	const t = messagesFor(locale);
	return (
		<section class="card recent">
			<h2>{t.home.recentHeading}</h2>
			<p class="hint">{t.home.recentHint(RECENT_ROOM_DAYS)}</p>
			<ul class="recent-rooms">
				{rooms.map((room) => (
					<li>
						<a href={`/rooms/${encodeURIComponent(room.id)}`}>
							<span class="recent-room-name">
								{room.name || t.room.fallbackRoomName(room.id)}
							</span>
							<code>{room.id}</code>
						</a>
					</li>
				))}
			</ul>
		</section>
	);
};

const HomePage: FC<{
	locale: Locale;
	session: UserSession;
	recentRooms: RecentRoom[];
	defaultRoomName: string;
	error?: string;
}> = ({ locale, session, recentRooms, defaultRoomName, error }) => {
	const t = messagesFor(locale);
	return (
		<main class="page page-home">
			<header class="home-table">
				<div class="flush-hand" aria-hidden="true">
					{FLUSH_HAND.map((value) => (
						<span>{value}</span>
					))}
				</div>
				<h1 class="app-name">{t.appName}</h1>
				<p class="lead">{t.tagline}</p>
			</header>
			<div class="home-body">
				{error ? <p class="error">{error}</p> : null}
				{recentRooms.length > 0 ? (
					<RecentRooms locale={locale} rooms={recentRooms} />
				) : null}
				<section class="card">
					<h2>{t.home.createHeading}</h2>
					<form method="post" action="/rooms">
						<label>
							{t.home.roomNameLabel}
							<input
								type="text"
								name="roomName"
								value={defaultRoomName}
								placeholder={t.home.roomNamePlaceholder}
								maxlength={100}
								required
							/>
						</label>
						<label>
							{t.home.hostNameLabel}
							<input
								type="text"
								name="hostName"
								value={session.name}
								maxlength={40}
								required
							/>
						</label>
						<button type="submit">{t.home.createButton}</button>
					</form>
				</section>
				<section class="card">
					<h2>{t.home.joinHeading}</h2>
					<p class="hint">{t.home.joinQrHint}</p>
					<form method="get" action="/rooms/join">
						<label>
							{t.home.roomCodeLabel}
							<input
								type="text"
								name="roomId"
								placeholder={t.home.roomCodePlaceholder}
								required
							/>
						</label>
						<button type="submit" class="secondary">
							{t.home.joinButton}
						</button>
					</form>
				</section>
			</div>
		</main>
	);
};

const RoomNotFoundPage: FC<{
	locale: Locale;
	roomId: string;
	recentRooms: RecentRoom[];
}> = ({ locale, roomId, recentRooms }) => {
	const t = messagesFor(locale);
	const codeClass = Array.from(roomId).length > 8 ? "long-code" : undefined;
	// 日本語は語句の間を空けない
	const gap = locale === "en" ? " " : "";
	return (
		<main class="page page-home">
			<div class="home-table not-found">
				<p class="not-found-app">{t.appName}</p>
				<div class="empty-seats" aria-hidden="true">
					<span></span>
					<span></span>
					<span></span>
				</div>
				<h1 id="not-found-title">
					{t.notFound.heading(roomId).map(({ text, code }) => (
						<>
							<span class={code && codeClass}>{text}</span>
							{gap}
						</>
					))}
				</h1>
				<p class="not-found-note" id="not-found-note">
					{t.notFound.note.map((phrase) => (
						<>
							<span>{phrase}</span>
							{gap}
						</>
					))}
				</p>
				<form method="get" action="/rooms/join">
					<label>
						{t.home.roomCodeLabel}
						<input
							type="text"
							name="roomId"
							value={roomId}
							class={codeClass}
							required
							autofocus
							autocomplete="off"
							autocapitalize="characters"
							spellcheck={false}
							aria-invalid="true"
							aria-describedby="not-found-title not-found-note"
						/>
					</label>
					<button type="submit">{t.home.joinButton}</button>
					{/* 同じ form に置き、直した後のコードで開けるようにする。Enter では先にある「参加する」が動く */}
					<button
						type="submit"
						class="open-new"
						formmethod="post"
						formaction="/rooms/open"
					>
						{t.notFound.openNew}
					</button>
				</form>
			</div>
			<div class="not-found-rest">
				{recentRooms.length > 0 ? (
					<RecentRooms locale={locale} rooms={recentRooms} />
				) : null}
				<a href="/">{t.notFound.backToTop}</a>
			</div>
		</main>
	);
};

// ルーム画面。<main> の中身はブラウザ側 (src/client/app.tsx) が hono/jsx/dom で描画するので空にしておく
// (render() は container.replaceChildren で中身を丸ごと置き換えるため、ここに入れたものは消える)。
// 表示言語はブラウザ側も <html lang> から読み取る (src/client/locale.ts)。
const RoomPage: FC<{ roomId: string; session: UserSession }> = ({
	roomId,
	session,
}) => (
	<>
		<main
			class="page page-room"
			data-room-id={roomId}
			data-user-id={session.userId}
			data-user-name={session.name}
		></main>
		<script type="module" src="/app.js"></script>
	</>
);

const StatsPage: FC<{ locale: Locale; days: DailyUsage[] }> = ({
	locale,
	days,
}) => {
	const t = messagesFor(locale).stats;
	return (
		<main class="page page-stats">
			<h1>{t.heading}</h1>
			<p class="hint">{t.about}</p>
			{days.length === 0 ? (
				<p>{t.empty}</p>
			) : (
				<table class="stats-table">
					<thead>
						<tr>
							<th scope="col">{t.date}</th>
							<th scope="col">{t.rooms}</th>
							<th scope="col">{t.reveals}</th>
						</tr>
					</thead>
					<tbody>
						{days.map(({ date, rooms, reveals }) => (
							<tr>
								<th scope="row">{date}</th>
								<td>{rooms}</td>
								<td>{reveals}</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</main>
	);
};

export function renderHome(
	locale: Locale,
	demo: boolean,
	origin: string,
	session: UserSession,
	recentRooms: RecentRoom[],
	defaultRoomName: string,
	error?: string,
) {
	return page(
		locale,
		demo,
		origin,
		"home",
		"/",
		messagesFor(locale).appName,
		<HomePage
			locale={locale}
			session={session}
			recentRooms={recentRooms}
			defaultRoomName={defaultRoomName}
			error={error}
		/>,
	);
}

export function renderRoom(
	locale: Locale,
	demo: boolean,
	origin: string,
	roomId: string,
	session: UserSession,
) {
	return page(
		locale,
		demo,
		origin,
		"room",
		`/rooms/${roomId}`,
		messagesFor(locale).room.pageTitle(roomId),
		<RoomPage roomId={roomId} session={session} />,
	);
}

export function renderStats(
	locale: Locale,
	demo: boolean,
	origin: string,
	days: DailyUsage[],
) {
	const t = messagesFor(locale);
	return page(
		locale,
		demo,
		origin,
		"home",
		"/stats",
		`${t.stats.heading} | ${t.appName}`,
		<StatsPage locale={locale} days={days} />,
	);
}

export function renderRoomNotFound(
	locale: Locale,
	demo: boolean,
	origin: string,
	roomId: string,
	recentRooms: RecentRoom[],
) {
	const t = messagesFor(locale);
	return page(
		locale,
		demo,
		origin,
		"room",
		`/rooms/${encodeURIComponent(roomId)}`,
		`${t.notFound.title} - ${t.appName}`,
		<RoomNotFoundPage
			locale={locale}
			roomId={roomId}
			recentRooms={recentRooms}
		/>,
	);
}
