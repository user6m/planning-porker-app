import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { blockedOperation } from "./block-release.mjs";

const BLOCKED = [
	"gh pr merge 12 --squash",
	"gh api -X PUT repos/o/r/pulls/12/merge",
	"gh api repos/o/r/pulls/12/ccr/auto_merge -X PUT",
	"gh workflow run release.yml",
	"gh api -X POST repos/o/r/actions/workflows/release.yml/dispatches -f ref=main",
	"gh api -X POST repos/o/r/actions/runs/1/pending_deployments",
	"git push origin main",
	"git push origin HEAD:main",
	"git -C /repo push origin +topic:refs/heads/main && echo ok",
	'git push origin "main"',
	"gh api -X PUT repos/o/r/contents/a.md -f message=x",
	"pnpm deploy",
	"cd app && pnpm exec wrangler deploy --minify",
	"pnpm exec wrangler deploy --dry-run; pnpm exec wrangler deploy",
	"pnpm exec wrangler rollback abc",
];
const ALLOWED = [
	"git push -u origin claude/auto-main-menu",
	"git push origin claude/maintenance",
	"git fetch origin main && git merge origin/main",
	"gh api repos/o/r/pulls/12",
	"gh api -X PUT repos/o/r/contents/a.md -f branch=claude/x -f message=x",
	"pnpm exec wrangler deploy --dry-run --env demo",
	"pnpm build && pnpm test",
];

for (const command of BLOCKED) {
	test(`止める: ${command}`, () =>
		assert.ok(blockedOperation(command, "claude/x")));
}
for (const command of ALLOWED) {
	test(`通す: ${command}`, () =>
		assert.equal(blockedOperation(command, "claude/x"), null));
}

test("main にいるときは、送り先のない push も止める", () => {
	assert.ok(blockedOperation("git push", "main"));
	assert.ok(blockedOperation("git push origin HEAD", "main"));
	assert.equal(blockedOperation("git push", "claude/x"), null);
});

test("hook として呼ぶと、止める操作と壊れた入力は終了コード 2 になる", () => {
	const run = (input) =>
		spawnSync(
			process.execPath,
			[fileURLToPath(new URL("block-release.mjs", import.meta.url))],
			{ input },
		).status;
	const bash = (command) =>
		JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: "/" });
	assert.equal(run(bash("gh pr merge 1")), 2);
	assert.equal(run(bash("git status")), 0);
	assert.equal(run("{"), 2);
});
