import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_LINES, problems } from "./small-fix-gate.mjs";

const bot = { login: "github-actions[bot]" };
const file = (filename, changes = 2, status = "modified") => ({
	filename,
	changes,
	status,
});
const pull = {
	state: "open",
	draft: false,
	user: { login: "owner" },
	base: { ref: "main" },
	head: { repo: { full_name: "owner/app" } },
	labels: [{ name: "small-fix" }, { name: "auto-release" }],
};
const check = {
	name: "test / Typecheck / Lint / Test",
	conclusion: "success",
	app: { slug: "github-actions" },
};
const demo = { context: "demo", state: "success", creator: bot };
const ok = {
	pull,
	repo: "owner/app",
	files: [
		file("src/client/room.tsx"),
		file("test/views.test.ts", 500),
		file("package.json"),
	],
	manifests: {
		before: { version: "1", dependencies: { hono: "4" } },
		after: { version: "2", dependencies: { hono: "4" } },
	},
	behind: 0,
	checks: [check],
	statuses: [demo],
};

test("条件がそろった小さな修正を通す", () => {
	assert.deepEqual(problems(ok), []);
});

test("見た目と文言だけの修正は、テストがなくても通す", () => {
	const files = [file("public/style.css"), file("src/i18n.ts")];
	assert.deepEqual(problems({ ...ok, files }), []);
});

for (const [name, change] of Object.entries({
	draft: { pull: { ...pull, draft: true } },
	閉じたPR: { pull: { ...pull, state: "closed" } },
	フォーク: {
		pull: { ...pull, head: { repo: { full_name: "other/app" } } },
	},
	オーナー以外のPR: { pull: { ...pull, user: { login: "dependabot[bot]" } } },
	main以外へのPR: { pull: { ...pull, base: { ref: "x" } } },
	"small-fixなし": { pull: { ...pull, labels: [{ name: "auto-release" }] } },
	"auto-releaseなし": { pull: { ...pull, labels: [{ name: "small-fix" }] } },
	依存の変更: {
		manifests: {
			...ok.manifests,
			after: { version: "2", dependencies: { hono: "5" } },
		},
	},
	行数の超過: { files: [file("public/style.css", MAX_LINES + 1)] },
	テストなし: { files: [file("src/client/room.tsx")] },
	ファイルの削除: { files: [file("test/views.test.ts", 2, "removed")] },
	古いmain: { behind: 1 },
	CIなし: { checks: [] },
	CIの失敗: { checks: [{ ...check, conclusion: "failure" }] },
	別のアプリのCI: { checks: [{ ...check, app: { slug: "other" } }] },
	デモなし: { statuses: [] },
	最新のデモが失敗: { statuses: [{ ...demo, state: "failure" }, demo] },
	bot以外のデモの記録: {
		statuses: [{ ...demo, creator: { login: "owner" } }],
	},
})) {
	test(`止める: ${name}`, () => {
		assert.equal(problems({ ...ok, ...change }).length, 1);
	});
}

for (const path of [
	"src/session.ts",
	"src/index.ts",
	"src/types.ts",
	"src/vote-stats.ts",
	"src/recent-rooms.ts",
	"src/durable-objects/poker-room.ts",
	"src/client/use-room-socket.ts",
	"src/client/my-vote.ts",
	"src/client/reveal-watch.ts",
	"src/client/tsconfig.json",
	"wrangler.jsonc",
	"pnpm-lock.yaml",
	".github/workflows/ci.yml",
	"scripts/small-fix-gate.mjs",
	".claude/settings.json",
	"CLAUDE.md",
]) {
	test(`承認が要るファイル: ${path}`, () => {
		const files = [...ok.files, file(path)];
		assert.match(problems({ ...ok, files }).join(), /承認が要るファイル/);
	});
}
