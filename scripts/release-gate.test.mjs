import assert from "node:assert/strict";
import { test } from "node:test";
import { decide } from "./release-gate.mjs";

const bot = { login: "github-actions[bot]" };
const ok = {
	pull: { labels: [{ name: "auto-release" }], merged_by: { login: "owner" } },
	owner: "owner",
	mergeTree: "tree",
	headTree: "tree",
	statuses: [{ context: "demo", state: "success", creator: bot }],
	version: "2026.12.0",
	tagExists: false,
};

test("条件がそろった候補だけを本番へ出す", () => {
	assert.deepEqual(decide(ok), { release: true });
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
	デモと違う内容: { mergeTree: "other" },
	CalVerでない: { version: "1.0" },
	リリース済み: { tagExists: true },
})) {
	test(`理由を付けて止める: ${name}`, () => {
		const result = decide({ ...ok, ...change });
		assert.equal(result.release, false);
		assert.ok(result.reason);
	});
}
