import assert from "node:assert/strict";
import { test } from "node:test";
import {
	changedFiles,
	decide,
	mergedPull,
	requireMerged,
} from "./release-gate.mjs";

const bot = { login: "github-actions[bot]" };
const ok = {
	pull: { labels: [{ name: "auto-release" }], merged_by: { login: "owner" } },
	owner: "owner",
	changes: [],
	statuses: [{ context: "demo", state: "success", creator: bot }],
	version: "2026.12.0",
	tagExists: false,
};

test("条件がそろった候補だけを本番へ出す", () => {
	assert.deepEqual(decide(ok), { release: true });
});

test("小さな修正は、GitHub Actions がマージしても本番へ出す", () => {
	const labels = [{ name: "auto-release" }, { name: "small-fix" }];
	const by = (merged_by, names = labels) =>
		decide({ ...ok, pull: { labels: names, merged_by } }).release;
	assert.equal(by(bot), true);
	assert.equal(by(bot, ok.pull.labels), false);
	assert.equal(by({ login: "other" }), false);
});

test("小さな修正の後に公開できなければ、理由を付けて止める", () => {
	const go = { release: true };
	const skip = { release: false };
	assert.equal(requireMerged(skip, { sha: "a" }), skip);
	assert.equal(requireMerged(go, { sha: "a", expected: "a" }), go);
	assert.ok(requireMerged(go, { sha: "b", expected: "a" }).reason);
	assert.ok(requireMerged(skip, { sha: "a", expected: "a" }).reason);
});

test("候補でないマージは、理由なしで対象外にする", () => {
	assert.deepEqual(decide({ ...ok, pull: undefined }), { release: false });
	assert.deepEqual(decide({ ...ok, pull: { labels: [] } }), { release: false });
});

for (const [name, change] of Object.entries({
	オーナー以外のマージ: { pull: { ...ok.pull, merged_by: { login: "other" } } },
	デモなし: { statuses: [] },
	最新のデモが失敗: {
		statuses: [
			{ context: "demo", state: "failure", creator: bot },
			...ok.statuses,
		],
	},
	bot以外が付けた成功: {
		statuses: [
			{ context: "demo", state: "success", creator: { login: "owner" } },
		],
	},
	デモと違う内容: { changes: ["src/index.ts"] },
	CalVerでない: { version: "1.0" },
	リリース済み: { tagExists: true },
})) {
	test(`理由を付けて止める: ${name}`, () => {
		const result = decide({ ...ok, ...change });
		assert.equal(result.release, false);
		assert.ok(result.reason);
	});
}

test("まとめPRをマージしたら、取り込んだPRではなくまとめPRを選ぶ", () => {
	const pull = (number, sha, ...labels) => ({
		number,
		merge_commit_sha: sha,
		labels: labels.map((name) => ({ name })),
	});
	const member = pull(1, "a", "next-release");
	const bundle = pull(2, "a", "auto-release", "demo");
	assert.equal(mergedPull([member, bundle], "a"), bundle);
	assert.equal(mergedPull([pull(3, "b", "auto-release"), member], "a"), member);
	assert.equal(mergedPull([], "a"), undefined);
	assert.throws(() => mergedPull([bundle, pull(4, "a", "auto-release")], "a"), {
		message: /#2, #4/,
	});
});

test("文書と .claude/ だけの違いは、デモとの違いに数えない", () => {
	const file = (path, sha) => ({ type: "blob", mode: "100644", path, sha });
	const before = [
		file("src/a.ts", "1"),
		file("docs/a.md", "1"),
		file("x", "1"),
	];
	const after = [
		file("src/a.ts", "2"),
		file("docs/a.md", "2"),
		file("README.md", "1"),
		file(".claude/skills/a.md", "1"),
		file("public/b.md", "1"),
	];
	assert.deepEqual(changedFiles(before, after).sort(), [
		"public/b.md",
		"src/a.ts",
		"x",
	]);
});
