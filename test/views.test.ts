import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import type { Bindings } from "../src/bindings";
import app from "../src/index";

// GET /rooms/:id は部屋名を取りに Durable Object へ問い合わせるので、実際の Bindings を渡す
const testEnv = { ...env, SESSION_SECRET: "test-secret" } as Bindings;

function recentCookie(
	rooms: { id: string; name: string; visitedAt: number }[],
) {
	return `pp_recent=${encodeURIComponent(JSON.stringify(rooms))}`;
}

describe("GET /", () => {
	it("トップページを hono/jsx でレンダリングする", async () => {
		const res = await app.request("/", {}, testEnv);
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toMatch(/text\/html/);

		const body = await res.text();
		expect(body.startsWith("<!doctype html>")).toBe(true);
		expect(body).toContain('<html lang="ja">');
		expect(body).toContain('class="page page-home"');
		expect(body).toContain("<title>みつもりフラッシュ</title>");
		expect(body).toContain('<h1 class="app-name">みつもりフラッシュ</h1>');
		// FOUC 防止のインラインスクリプトがエスケープされずに埋め込まれている
		expect(body).toContain('localStorage.getItem("pp-theme")');
		expect(body).toContain('id="theme-menu-root"');
		expect(body).toContain('href="/favicon.ico" sizes="32x32"');
		expect(body).toContain('href="/favicon.svg" type="image/svg+xml"');
		expect(body).toContain('rel="apple-touch-icon"');
		// 言語メニューのボタンは今の言語を示し、選択肢には両方の言語が並ぶ (戻り先は今のページ)
		expect(body).toContain('aria-label="表示言語: 日本語"');
		expect(body).toMatch(/href="\/lang\/ja\?to=%2F"[^>]*aria-current="true"/);
		expect(body).toContain('href="/lang/en?to=%2F"');
		expect(body).toContain(">English</a>");
		expect(body).toContain(
			`<footer class="app-footer">v${pkg.version}</footer>`,
		);
		expect(body).toContain(
			'<script type="module" src="/corner-controls.js"></script>',
		);
		expect(body).not.toContain('class="error"');
		expect(body).toMatch(/name="hostName" value="\p{Emoji} [ァ-ー]+\d{2}"/u);
		// 部屋名も手入力せずに済むよう、ランダムな既定値が入っている
		expect(body).toMatch(/name="roomName" value="[^"]+の動物園"/);
	});
});

describe("トップページの説明", () => {
	it.each([
		[
			"ja",
			[/全員のカードを一斉に開いて/, /割れたら、誰から話を聞くか/, /登録不要/],
		],
		["en", [/Reveal everyone&#39;s cards at once/, /who to ask/, /No sign-up/]],
	] as const)(
		"このアプリで分かることと、登録不要を伝える (%s)",
		async (lang, parts) => {
			const res = await app.request(
				"/",
				{ headers: { "accept-language": lang } },
				testEnv,
			);
			const lead = (await res.text()).match(/<p class="lead">([^<]*)</)?.[1];
			for (const part of parts) expect(lead).toMatch(part);
		},
	);
});

describe("前の公開URL", () => {
	const movedTo = "https://point-flush.te0.workers.dev/";
	const previousEnv = { ...testEnv, MOVED_TO: movedTo } as Bindings;

	it("トップページだけを新しいURLへ転送し、部屋はそのまま開ける", async () => {
		const home = await app.request("/", {}, previousEnv);
		expect(home.status).toBe(302);
		expect(home.headers.get("location")).toBe(movedTo);

		const created = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "前の部屋", hostName: "x" }),
			},
			testEnv,
		);
		const path = created.headers.get("location") ?? "";
		const room = await app.request(path, {}, previousEnv);
		expect(room.status).toBe(200);
		expect(await room.text()).toContain('class="page page-room"');
	});

	it("前のURLにも無い部屋は、新しいURLで開く", async () => {
		const res = await app.request("/rooms/OLDROOM2", {}, previousEnv);
		expect(res.headers.get("location")).toBe(`${movedTo}rooms/OLDROOM2`);

		const opened = await app.request("/rooms/OLDROOM2", {}, testEnv);
		expect(opened.status).toBe(200);
	});

	it("新しい部屋は作らせず、新しいURLへ送る", async () => {
		const res = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "部屋", hostName: "x" }),
			},
			previousEnv,
		);
		expect(res.status).toBe(303);
		expect(res.headers.get("location")).toBe(movedTo);
	});

	it("新しいURLに無い部屋コードは、前のURLの同じ部屋へ送る", async () => {
		const unknown = await app.request(
			`${movedTo}rooms/join?roomId=oldroom3`,
			{},
			testEnv,
		);
		expect(unknown.headers.get("location")).toBe(
			"https://planning-porker-app.te0.workers.dev/rooms/OLDROOM3",
		);

		const created = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "新しい部屋", hostName: "x" }),
			},
			testEnv,
		);
		const path = created.headers.get("location") ?? "";
		const known = await app.request(
			`${movedTo}rooms/join?roomId=${path.replace("/rooms/", "")}`,
			{},
			testEnv,
		);
		expect(known.headers.get("location")).toBe(path);
	});

	it("デモや手元の環境では、ほかのURLへ送らない", async () => {
		const res = await app.request(
			"http://localhost:8787/rooms/join?roomId=OLDROOM4",
			{},
			testEnv,
		);
		expect(res.headers.get("location")).toBe("/rooms/OLDROOM4");
	});
});

describe("デモ環境の表示", () => {
	const demoEnv = { ...testEnv, APP_ENV: "demo" } as Bindings;

	it("デモではバージョン付きの表示を出し、検索結果に載せない", async () => {
		for (const path of ["/", "/rooms/DEMOTEST"]) {
			const res = await app.request(path, {}, demoEnv);
			expect(res.headers.get("x-robots-tag")).toBe("noindex");
			const body = await res.text();
			expect(body).toContain(
				`<p class="demo-badge">デモ版 v${pkg.version}</p>`,
			);
			expect(body).toContain("実名や社外秘の情報は入力しないでください");
		}
	});

	it("本番ではどちらも出さない", async () => {
		const res = await app.request("/", {}, testEnv);
		expect(res.headers.get("x-robots-tag")).toBeNull();
		expect(await res.text()).not.toContain("demo-badge");
	});
});

describe("リンクを貼ったときの見え方", () => {
	const preview = async (path: string) => {
		const res = await app.request(`https://example.com${path}`, {}, testEnv);
		const head = (await res.text()).split("</head>")[0] ?? "";
		const content = (name: string) =>
			head.match(
				new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`),
			)?.[1];
		return { res, content };
	};

	it("部屋は、用途と登録不要を日英で伝える", async () => {
		const { content } = await preview("/rooms/PREVIEW1");
		expect(content("og:title")).toMatch(
			/チーム見積もりの招待.*Estimate with your team/,
		);
		expect(content("og:description")).toMatch(
			/^登録不要 \/ Estimate with no sign-up/,
		);
		expect(content("description")).toBe(content("og:description"));
	});

	it("トップは、部屋とは違う紹介文にする", async () => {
		const home = (await preview("/")).content;
		const room = (await preview("/rooms/PREVIEW1")).content;
		expect(home("og:title")).toBe("みつもりフラッシュ / Point Flush");
		expect(home("og:description")).toMatch(
			/^登録不要のスクラムポーカー \/ Scrum poker with no sign-up/,
		);
		expect(home("og:description")).not.toBe(room("og:description"));
	});

	it("部屋の名前、コード、参加者の名前を入れない", async () => {
		const created = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({
					roomName: "社外秘の見積もり",
					hostName: "山田",
				}),
			},
			testEnv,
		);
		const path = created.headers.get("location") ?? "";
		const cookie = created.headers.getSetCookie().join("; ");
		const res = await app.request(path, { headers: { cookie } }, testEnv);
		const metas = (await res.text()).match(/<meta [^>]*>/g)?.join("") ?? "";
		expect(metas).toContain("og:title");
		expect(metas).toContain('property="og:site_name"');
		for (const secret of ["社外秘", "山田", path.split("/").pop() ?? ""]) {
			expect(metas).not.toContain(secret);
		}
	});

	it("画像は、開いているサイト自身のURLにする", async () => {
		for (const path of ["/", "/rooms/PREVIEW1"]) {
			expect((await preview(path)).content("og:image")).toBe(
				"https://example.com/link-preview.png",
			);
		}
	});

	it("本番でも、部屋だけを検索結果に載せない", async () => {
		const robots = async (path: string) =>
			(await preview(path)).res.headers.get("x-robots-tag");
		expect(await robots("/rooms/PREVIEW1")).toBe("noindex");
		expect(await robots("/")).toBeNull();
	});
});

describe("POST /rooms のバリデーション", () => {
	it("入力が不足していればエラー付きでトップページを 400 で返す", async () => {
		const res = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "", hostName: "x" }),
			},
			testEnv,
		);
		expect(res.status).toBe(400);
		const body = await res.text();
		expect(body).toContain(
			'<p class="error">部屋の名前と表示名を入力してください</p>',
		);
		// 部屋名が空だったので、既定値を入れ直した状態で返す
		expect(body).toMatch(/name="roomName" value="[^"]+の動物園"/);
	});

	it("エラー時も入力済みの部屋名は残す", async () => {
		const res = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "スプリント12", hostName: "" }),
			},
			testEnv,
		);
		expect(res.status).toBe(400);
		expect(await res.text()).toContain('name="roomName" value="スプリント12"');
	});
});

describe("GET /rooms/:id", () => {
	it("クライアントがマウントする空の <main> と data 属性を出力する", async () => {
		const res = await app.request("/rooms/ab12cd34", {}, testEnv);
		expect(res.status).toBe(200);

		const body = await res.text();
		expect(body).toContain("<title>部屋 AB12CD34 - みつもりフラッシュ</title>");
		expect(body).toContain(
			'class="page page-room" data-room-id="AB12CD34" data-user-id="',
		);
		expect(body).toMatch(/data-user-name="\p{Emoji} [ァ-ー]+\d{2}"/u);
		expect(body).toContain('<script type="module" src="/app.js"></script>');
	});

	it("ユーザー由来の値を HTML エスケープする", async () => {
		const { renderRoom } = await import("../src/views");
		const html = String(
			await renderRoom("ja", false, "https://example.com", "AB12CD34", {
				userId: "u1",
				name: "<b>x</b>",
			}),
		);
		expect(html).toContain('data-user-name="&lt;b&gt;x&lt;/b&gt;"');
		expect(html).not.toContain("<b>x</b>");
	});
});

describe("表示言語", () => {
	const en = { "accept-language": "en-US,en;q=0.9" };

	it("Accept-Language が英語ならトップページを英語で返す", async () => {
		const res = await app.request("/", { headers: en }, testEnv);
		const body = await res.text();
		expect(body).toContain('<html lang="en">');
		expect(body).toContain("<title>Point Flush</title>");
		expect(body).toContain("<h2>Create a new room</h2>");
		expect(body).toContain("<h2>Join a room</h2>");
		expect(body).toMatch(/name="hostName" value="\p{Emoji} [A-Z][a-z]+\d{2}"/u);
		expect(body).toMatch(/name="roomName" value="[^"]+ Zoo"/);
		expect(body).toContain('aria-label="Language: English"');
		expect(body).toMatch(/href="\/lang\/en\?to=%2F"[^>]*aria-current="true"/);
		expect(body).toContain('href="/lang/ja?to=%2F"');
		expect(body).toContain(">日本語</a>");
	});

	it("対応していない言語の Accept-Language は既定 (日本語) で返す", async () => {
		const res = await app.request(
			"/",
			{ headers: { "accept-language": "fr-FR,fr;q=0.9" } },
			testEnv,
		);
		expect(await res.text()).toContain('<html lang="ja">');
	});

	it("ルーム画面のタイトルと切り替えリンクも英語になる", async () => {
		const res = await app.request("/rooms/ab12cd34", { headers: en }, testEnv);
		const body = await res.text();
		expect(body).toContain("<title>Room AB12CD34 - Point Flush</title>");
		expect(body).toContain('href="/lang/ja?to=%2Frooms%2FAB12CD34"');
	});

	it("英語で作成に失敗したときのエラーも英語で返す", async () => {
		const res = await app.request(
			"/rooms",
			{
				method: "POST",
				headers: en,
				body: new URLSearchParams({ roomName: "", hostName: "x" }),
			},
			testEnv,
		);
		expect(res.status).toBe(400);
		expect(await res.text()).toContain(
			'<p class="error">Enter a room name and your display name</p>',
		);
	});

	it("GET /lang/:locale は Cookie に記録して元のページへ戻す", async () => {
		const res = await app.request(
			"/lang/en?to=%2Frooms%2FAB12CD34",
			{},
			testEnv,
		);
		expect(res.status).toBe(303);
		expect(res.headers.get("location")).toBe("/rooms/AB12CD34");
		expect(res.headers.get("set-cookie")).toMatch(/pp_lang=en/);
	});

	it("Cookie の言語は Accept-Language より優先される", async () => {
		const res = await app.request(
			"/",
			{ headers: { ...en, cookie: "pp_lang=ja" } },
			testEnv,
		);
		expect(await res.text()).toContain('<html lang="ja">');
	});

	it.each([
		"//evil.example",
		"/\\evil.example",
		"///evil.example",
		"//self.invalid",
		"/\t/evil.example",
		"/\n/evil.example",
		"/\r\\evil.example",
		"\t//evil.example",
		"https://evil.example",
		"/rooms/AB12CD34\r\nx: y",
	])("サイト内のパスと言い切れない戻り先 %j は、トップへ戻す", async (to) => {
		const res = await app.request(
			`/lang/en?to=${encodeURIComponent(to)}`,
			{},
			testEnv,
		);
		expect(res.headers.get("location")).toBe("/");
	});

	it.each(["/", "/?error=1#top", "/rooms/AB12CD34?name=%E8%8A%B1&x=%2F%2Fy"])(
		"サイト内の戻り先 %j は、そのまま使う",
		async (to) => {
			const res = await app.request(
				`/lang/en?to=${encodeURIComponent(to)}`,
				{},
				testEnv,
			);
			expect(res.headers.get("location")).toBe(to);
		},
	);

	it("未対応の言語コードや外部URLへの戻り先は無視する", async () => {
		const res = await app.request(
			"/lang/fr?to=https%3A%2F%2Fevil.example",
			{},
			testEnv,
		);
		expect(res.status).toBe(303);
		expect(res.headers.get("location")).toBe("/");
		expect(res.headers.get("set-cookie")).toBeNull();

		const openRedirect = await app.request(
			"/lang/en?to=%2F%2Fevil.example",
			{},
			testEnv,
		);
		expect(openRedirect.headers.get("location")).toBe("/");
	});
});

describe("最近開いた部屋", () => {
	const DAY_MS = 24 * 60 * 60 * 1000;

	it("部屋を開くと部屋名つきで Cookie に記録する", async () => {
		const created = await app.request(
			"/rooms",
			{
				method: "POST",
				body: new URLSearchParams({ roomName: "スプリント12", hostName: "x" }),
			},
			testEnv,
		);
		const location = created.headers.get("location") ?? "";
		const roomId = location.split("/").pop();

		const res = await app.request(location, {}, testEnv);
		const cookie = res.headers.get("set-cookie") ?? "";
		const value = /pp_recent=([^;]+)/.exec(cookie)?.[1] ?? "";
		const rooms = JSON.parse(decodeURIComponent(value));
		expect(rooms).toHaveLength(1);
		expect(rooms[0]).toMatchObject({ id: roomId, name: "スプリント12" });
	});

	it("同じ部屋は先頭にまとめ、既存の履歴を後ろに残す", async () => {
		const now = Date.now();
		const res = await app.request(
			"/rooms/bbbb2222",
			{
				headers: {
					cookie: recentCookie([
						{ id: "AAAA1111", name: "A", visitedAt: now - 1000 },
						{ id: "BBBB2222", name: "", visitedAt: now - 2000 },
					]),
				},
			},
			testEnv,
		);
		const value = /pp_recent=([^;]+)/.exec(
			res.headers.get("set-cookie") ?? "",
		)?.[1];
		const rooms = JSON.parse(decodeURIComponent(value ?? ""));
		expect(rooms.map((r: { id: string }) => r.id)).toEqual([
			"BBBB2222",
			"AAAA1111",
		]);
	});

	it("トップページに期限内の部屋だけをリンクで表示する", async () => {
		const now = Date.now();
		const res = await app.request(
			"/",
			{
				headers: {
					cookie: recentCookie([
						{ id: "AAAA1111", name: "<b>見積もり</b>", visitedAt: now },
						{ id: "BBBB2222", name: "", visitedAt: now - DAY_MS },
						{ id: "CCCC3333", name: "古い部屋", visitedAt: now - 15 * DAY_MS },
					]),
				},
			},
			testEnv,
		);
		const body = await res.text();
		expect(body).toContain("<h2>最近開いた部屋</h2>");
		expect(body).toContain('href="/rooms/AAAA1111"');
		expect(body).toContain("&lt;b&gt;見積もり&lt;/b&gt;");
		// 名前の無い部屋はルーム画面と同じ既定の名前で出す
		expect(body).toContain("部屋 BBBB2222");
		expect(body).not.toContain("CCCC3333");
	});

	it("履歴が無い/壊れているときはセクションを出さない", async () => {
		for (const cookie of ["", "pp_recent=not-json", "pp_recent=%7B%7D"]) {
			const res = await app.request("/", { headers: { cookie } }, testEnv);
			expect(await res.text()).not.toContain("最近開いた部屋");
		}
	});
});

describe("トップページの言語をURLで指定する", () => {
	const open = async (
		path: string,
		cookie = "",
		acceptLanguage = "ja",
		init: RequestInit = {},
	) => {
		const res = await app.request(
			`https://example.com${path}`,
			{ ...init, headers: { cookie, "accept-language": acceptLanguage } },
			testEnv,
		);
		const body = await res.text();
		return {
			res,
			body,
			lang: /<html lang="([^"]*)"/.exec(body)?.[1],
			savedLang: res.headers
				.getSetCookie()
				.find((value) => value.startsWith("pp_lang="))
				?.split(";")[0],
		};
	};
	const createRoom = (fields: Record<string, string>, cookie = "") =>
		open("/rooms", cookie, "ja", {
			method: "POST",
			body: new URLSearchParams({
				roomName: "部屋",
				hostName: "たろう",
				...fields,
			}),
		});

	it.each([
		["en", "pp_lang=ja", "ja"],
		["ja", "pp_lang=en", "en"],
		["en", "", "ja"],
		["ja", "", "en"],
	])(
		"/?lang=%s は、前に選んだ言語 (%j) とブラウザの言語 (%s) より優先し、保存はしない",
		async (lang, cookie, acceptLanguage) => {
			const home = await open(`/?lang=${lang}`, cookie, acceptLanguage);
			expect(home.lang).toBe(lang);
			expect(home.savedLang).toBeUndefined();
			expect(home.body).toContain(
				`<input type="hidden" name="lang" value="${lang}"/>`,
			);
			// 残すと、メニューで選び直しても、URLの言語のままになる
			expect(home.body).toContain('href="/lang/ja?to=%2F"');
		},
	);

	it.each(["/", "/?lang=", "/?lang=fr", "/?lang=EN"])(
		"%s は今までどおり、前に選んだ言語で開く",
		async (path) => {
			const home = await open(path, "pp_lang=en");
			expect(home.lang).toBe("en");
			expect(home.body).not.toContain('name="lang"');
		},
	);

	it("部屋の言語は、URLでは変わらない", async () => {
		expect((await open("/rooms/LANGROOM?lang=en")).lang).toBe("ja");
	});

	it("言語を選んだことがない人が部屋を作ると、部屋に引き継ぐ", async () => {
		const created = await createRoom({ lang: "en" });
		expect(created.res.status).toBe(303);
		expect(created.savedLang).toBe("pp_lang=en");
	});

	it("言語を選んだことがある人が部屋を作っても、選んだ言語を変えない", async () => {
		const created = await createRoom({ lang: "en" }, "pp_lang=ja");
		expect(created.res.status).toBe(303);
		expect(created.savedLang).toBeUndefined();
	});

	it("入力漏れで出し直すページも、URLの言語のままにする", async () => {
		const retry = await createRoom({ lang: "en", roomName: "" }, "pp_lang=ja");
		expect(retry.res.status).toBe(400);
		expect(retry.lang).toBe("en");
		expect(retry.body).toContain('name="lang" value="en"');
		expect(retry.savedLang).toBeUndefined();
	});

	it.each([
		["ja", /^登録不要のスクラムポーカー。.*誰から話を聞くか/, /[a-z]/i],
		["en", /^Scrum poker with no sign-up\..*whom to ask/, /[ぁ-ん]/],
	] as const)(
		"検索結果の説明は、その言語だけで書く (%s)",
		async (lang, text, other) => {
			const { body } = await open(`/?lang=${lang}`);
			const description = /<meta name="description" content="([^"]*)"/.exec(
				body,
			)?.[1];
			expect(description).toMatch(text);
			expect(description).not.toMatch(other);
		},
	);

	it("トップページのどの言語でも、同じURLの対応を載せる", async () => {
		for (const path of ["/", "/?lang=ja", "/?lang=en"]) {
			const { body } = await open(path);
			for (const [hreflang, href] of [
				["ja", "https://example.com/?lang=ja"],
				["en", "https://example.com/?lang=en"],
				["x-default", "https://example.com/"],
			]) {
				expect(body).toContain(
					`<link rel="alternate" hreflang="${hreflang}" href="${href}"/>`,
				);
			}
		}
		for (const path of ["/rooms/LANGROOM", "/stats"]) {
			expect((await open(path)).body).not.toContain('rel="alternate"');
		}
	});
});
