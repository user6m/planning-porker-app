import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { Bindings } from "../src/bindings";
import { resolveLocale } from "../src/locale";
import { getOrCreateSession, persistSession } from "../src/session";

function makeApp() {
	const app = new Hono<{ Bindings: Bindings }>();
	app.get("/whoami", async (c) => {
		const session = await getOrCreateSession(c, resolveLocale(c));
		return c.json(session);
	});
	app.post("/rename", async (c) => {
		const session = await getOrCreateSession(c, resolveLocale(c));
		const renamed = { ...session, name: c.req.query("name") ?? "リネーム後" };
		await persistSession(c, renamed);
		return c.json(renamed);
	});
	return app;
}

// このテストは Cookie の署名/検証だけを見るので、DurableObjectNamespace はダミーで十分
const testEnv = { SESSION_SECRET: "test-secret" } as unknown as Bindings;

describe("session cookie", () => {
	it("issues a new session with a Set-Cookie header when none exists", async () => {
		const app = makeApp();
		const res = await app.request("/whoami", {}, testEnv);
		expect(res.status).toBe(200);
		expect(res.headers.get("set-cookie")).toMatch(/pp_session=/);

		const body = await res.json<{ userId: string; name: string }>();
		expect(body.userId).toMatch(/^[0-9a-f-]{36}$/);
		expect(body.name).toMatch(/^\p{Emoji} [ァ-ー]+\d{2}$/u);
	});

	it("names a new guest in the language of the request", async () => {
		const app = makeApp();
		const res = await app.request(
			"/whoami",
			{ headers: { "accept-language": "en-US,en;q=0.9" } },
			testEnv,
		);
		const body = await res.json<{ name: string }>();
		expect(body.name).toMatch(/^\p{Emoji} [A-Z][a-z]+\d{2}$/u);
	});

	it("renames an undecided guest in the language of the request", async () => {
		const app = makeApp();
		const first = await app.request("/whoami", {}, testEnv);
		const cookie = first.headers.get("set-cookie")?.split(";")[0] ?? "";
		const firstBody = await first.json<{ name: string }>();

		const second = await app.request(
			"/whoami",
			{ headers: { cookie, "accept-language": "en-US,en;q=0.9" } },
			testEnv,
		);
		const secondBody = await second.json<{ name: string }>();
		// 絵文字と数字は引き継いだまま、動物の名前だけが英語になる
		expect(secondBody.name).toMatch(/^\p{Emoji} [A-Z][a-z]+\d{2}$/u);
		expect(secondBody.name.split(" ")[0]).toBe(firstBody.name.split(" ")[0]);
		expect(secondBody.name.slice(-2)).toBe(firstBody.name.slice(-2));
		expect(second.headers.get("set-cookie")).toMatch(/pp_session=/);
	});

	it.each([
		["ゲスト1234", "🦑 イカ40"],
		["Guest9999", "🐝 ミツバチ79"],
		// 以前の既定の名前は1000以上なので、自分で決めた名前だと分かる
		["Guest0412", "Guest0412"],
	])("turns the old default name %s into %s", async (oldName, expected) => {
		const app = makeApp();
		const old = await app.request(
			`/rename?name=${encodeURIComponent(oldName)}`,
			{ method: "POST" },
			testEnv,
		);
		const cookie = old.headers.getSetCookie().at(-1)?.split(";")[0] ?? "";

		const res = await app.request("/whoami", { headers: { cookie } }, testEnv);
		const body = await res.json<{ name: string }>();
		expect(body.name).toBe(expected);
	});

	it("keeps a name the user chose when the language changes", async () => {
		const app = makeApp();
		const renamed = await app.request("/rename", { method: "POST" }, testEnv);
		const cookie = renamed.headers.getSetCookie().at(-1)?.split(";")[0] ?? "";

		const res = await app.request(
			"/whoami",
			{ headers: { cookie, "accept-language": "en-US,en;q=0.9" } },
			testEnv,
		);
		const body = await res.json<{ name: string }>();
		expect(body.name).toBe("リネーム後");
	});

	it("reuses the same identity across requests that send the cookie back", async () => {
		const app = makeApp();
		const first = await app.request("/whoami", {}, testEnv);
		const cookie = first.headers.get("set-cookie")?.split(";")[0];
		expect(cookie).toBeTruthy();

		const second = await app.request(
			"/whoami",
			{ headers: { cookie: cookie ?? "" } },
			testEnv,
		);
		const firstBody = await first.json<{ userId: string }>();
		const secondBody = await second.json<{ userId: string }>();
		expect(secondBody.userId).toBe(firstBody.userId);
	});

	it("rejects a tampered cookie and issues a fresh session instead", async () => {
		const app = makeApp();
		const first = await app.request("/whoami", {}, testEnv);
		const rawCookie = first.headers.get("set-cookie")?.split(";")[0] ?? "";
		const tampered = `${rawCookie}tampered`;

		const second = await app.request(
			"/whoami",
			{ headers: { cookie: tampered } },
			testEnv,
		);
		const firstBody = await first.json<{ userId: string }>();
		const secondBody = await second.json<{ userId: string }>();
		expect(secondBody.userId).not.toBe(firstBody.userId);
	});

	it("persists a renamed session back into the cookie", async () => {
		const app = makeApp();
		const res = await app.request("/rename", { method: "POST" }, testEnv);
		// getOrCreateSession (新規発行) と persistSession (リネーム) の2回分 Set-Cookie が付くので、最後の値を使う
		const setCookies = res.headers.getSetCookie();
		const cookie = setCookies.at(-1)?.split(";")[0];

		const check = await app.request(
			"/whoami",
			{ headers: { cookie: cookie ?? "" } },
			testEnv,
		);
		const body = await check.json<{ name: string }>();
		expect(body.name).toBe("リネーム後");
	});
});
