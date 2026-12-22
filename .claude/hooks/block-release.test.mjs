import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { blockedOperation, blockedTool } from "./release-rules.mjs";

const RUNS = {
	1: ".github/workflows/demo.yml",
	2: ".github/workflows/release.yml",
};
const check = (command) => blockedOperation(command, (id) => RUNS[id]);

const BLOCKED = [
	"gh pr merge 12 --squash",
	"gh pr -R o/r merge 12",
	"echo start && GH_TOKEN=x gh pr merge 12",
	'bash -c "gh pr merge 12"',
	"bash <<'EOF'\ngh pr merge 12\nEOF",
	'echo "$(gh pr merge 12)"',
	"gh api -X PUT repos/o/r/pulls/12/merge",
	"gh api repos/o/r/pulls/12/merge --method=PUT",
	"gh api -XPUT repos/o/r/pulls/12/ccr/auto_merge",
	"curl -X PUT https://api.github.com/repos/o/r/pulls/12/merge",
	"gh workflow run release.yml",
	"gh workflow -R o/r run 123",
	"gh api repos/o/r/actions/workflows/123/dispatches -f ref=main",
	"gh run rerun 2",
	"gh api -X POST repos/o/r/actions/runs/2/rerun-failed-jobs",
	"gh api -X POST repos/o/r/actions/runs/1/pending_deployments",
	"gh api graphql -f query='mutation { updateRef }'",
	"gh api -X DELETE repos/o/r/rulesets/1",
	"git push origin main",
	"git push origin HEAD:main",
	"git push \\\n  origin main",
	"git -C /repo push origin +topic:refs/heads/main && echo ok",
	'git push origin "main"',
	"git push",
	"git push 2>&1 | tail -1",
	"git checkout main && git push origin HEAD",
	'git push origin "$BRANCH"',
	"git push --all origin",
	"git fetch origin pull/12/head:x",
	"gh pr checkout 12",
	"gh api -X PUT repos/o/r/contents/a.md -f message=x",
	"gh api -X PUT repos/o/r/contents/a.md -f branch=main -f message=x",
	"pnpm deploy",
	"pnpm run deploy",
	"cd app && pnpm exec wrangler deploy --minify",
	"pnpm wrangler deploy",
	"pnpm exec wrangler deploy --dry-run; pnpm exec wrangler deploy",
	"npx wrangler rollback abc",
	"timeout 50 ./node_modules/.bin/wrangler versions deploy",
	"pnpm -C app exec wrangler deploy",
	"pnpm --filter x exec wrangler deploy",
	"git push origin main>/dev/null",
	"git push origin heads/main",
	"git push origin @",
	"git push origin '*:*'",
	"env -u X git push origin main",
	"sudo -u me git push origin main",
	"echo 12 | xargs -I {} gh pr merge {}",
	"cat <<'EOF' | bash\ngh pr merge 12\nEOF",
	"gh api graphql -F query=@m.graphql",
	"cat <<\\EOF > a\nx\nEOF\ngit push origin main",
	"((x=1<<2))\ngit push origin main",
	'git commit -m "$(cat <<\'EOF\'\n:) say "x\nEOF\n)" && git push origin main',
	"(cd app; git push origin main)",
	"git fetch https://github.com/other/repo",
	"git remote add other https://github.com/other/repo",
];
const ALLOWED = [
	"git push -u origin claude/auto-main-menu",
	"git push origin claude/maintenance 2>&1 | tail -1",
	"git push origin HEAD:claude/x",
	"git fetch origin main && git merge origin/main",
	"git commit -m 'gh pr merge を止める' # don't",
	"cat > a.md <<'EOF'\ngh pr merge 12\ngit push origin main\nEOF\necho done",
	"grep -rn 'wrangler deploy' docs",
	"gh api repos/o/r/pulls/12",
	"gh api repos/o/r/pulls/12/merge",
	"gh api repos/o/r/issues/12/comments -f body='gh pr merge'",
	"gh api -X POST repos/o/r/pulls/12/ccr/ready_for_review",
	"gh api -X PUT repos/o/r/contents/a.md -f branch=claude/x -f message=x",
	"gh run rerun 1 --failed",
	"pnpm exec wrangler deploy --dry-run --env demo",
	"pnpm build && pnpm test",
	"git commit -m 'pull/12/head を止める'",
	"git commit -F - <<'EOF'\n1) don't gh pr merge\nEOF\ngit push origin claude/x 2>&1 | tail -1",
	'git commit -m "$(cat <<\'EOF\'\n:) say "x\nEOF\n)" && git push origin claude/x',
	"for i in $(seq 3); do echo $((i + 1)); done",
	"x=$(gh api repos/o/r --jq '.[] | select(.a == \"b\")')",
	"git remote -v && git fetch -q origin main claude/x",
];

for (const command of BLOCKED) {
	test(`止める: ${command}`, () => assert.ok(check(command)));
}
for (const command of ALLOWED) {
	test(`通す: ${command}`, () => assert.equal(check(command), null));
}

test("読みきれないコマンドは例外にして、hook に止めさせる", () => {
	for (const command of ['echo "a', "echo $(ls", "cat <<EOF\nx", "echo 'a"]) {
		assert.throws(() => check(command));
	}
});

test("GitHub の MCP ツールは、マージと main への書き込みを止める", () => {
	assert.ok(blockedTool("mcp__github__merge_pull_request", {}));
	assert.ok(blockedTool("mcp__github__push_files", { branch: "main" }));
	assert.ok(blockedTool("mcp__github__create_or_update_file", {}));
	assert.equal(
		blockedTool("mcp__github__push_files", { branch: "claude/x" }),
		null,
	);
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
