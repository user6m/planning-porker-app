// オーナーの承認なしでマージしてよい「小さな修正」かを判定する (docs/AUTO_RELEASE.md の「小さな修正」)。
// small-fix.yml から呼ばれ、GITHUB_OUTPUT に ok / sha / reasons を書く。
// 迷うものは通さない。通らなければ、いつもどおりオーナーの承認を待つだけで済む。
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
	api,
	CALVER,
	CANDIDATE_LABEL,
	DEMO_STATUS_CONTEXT,
	tagExists,
} from "./release-gate.mjs";

export const SMALL_FIX_LABEL = "small-fix";
export const MAX_LINES = 80;
/** 今ある検証を大きく書き換えるなら、小さな修正ではない */
export const MAX_TEST_DELETIONS = 20;
const CI_CHECK = "test / Typecheck / Lint / Test";

// 票の扱い、通信、保存、Cookie、設定に関わるファイルは入れない
const ALLOWED = [
	/^src\/client\/(?!use-room-socket|my-vote|reveal-watch|language-switch)[\w-]+\.tsx?$/,
	/^src\/(i18n\.ts|views\.tsx)$/,
	/^public\/style\.css$/,
	/^test\/[\w-]+\.test\.ts$/,
	/^package\.json$/,
];
const TEST = /^test\//;
/** 自動テストでは直ったことを確かめられないファイル */
const NO_TEST_NEEDED = /^(public\/style\.css|src\/i18n\.ts|package\.json)$/;

function withoutVersion(manifest) {
	const { version: _, ...rest } = manifest;
	return JSON.stringify(rest);
}

/** @returns 通さない理由の一覧。空なら、承認なしでマージしてよい */
export function problems({
	pull,
	repo,
	files,
	manifests,
	behind,
	checks,
	statuses,
	released,
	waiting,
}) {
	const found = [];
	const owner = repo.split("/")[0];
	const labels = pull.labels.map(({ name }) => name);
	if (
		pull.state !== "open" ||
		pull.draft ||
		pull.base.ref !== "main" ||
		pull.head.repo?.full_name !== repo ||
		pull.user.login !== owner
	) {
		found.push("このリポジトリの main に向けた、レビュー済みのPRではない");
	}
	for (const label of [SMALL_FIX_LABEL, CANDIDATE_LABEL]) {
		if (!labels.includes(label)) found.push(`${label} ラベルがない`);
	}

	if (files.length !== pull.changed_files) {
		found.push("変えたファイルが多く、全部を確かめられない");
	}
	const outside = files.filter(
		({ filename, status }) =>
			!(status === "modified" || (status === "added" && TEST.test(filename))) ||
			!ALLOWED.some((pattern) => pattern.test(filename)),
	);
	if (outside.length > 0) {
		found.push(
			`承認が要るファイルを変えている: ${outside.map(({ filename }) => filename).join(", ")}`,
		);
	}
	if (withoutVersion(manifests.before) !== withoutVersion(manifests.after)) {
		found.push("package.json のバージョン以外を変えている");
	}
	const lines = files
		.filter(({ filename }) => !TEST.test(filename))
		.reduce((sum, { changes }) => sum + changes, 0);
	if (lines > MAX_LINES) {
		found.push(`変更が${lines}行ある (テストを除いて${MAX_LINES}行まで)`);
	}
	const deletions = files
		.filter(({ filename }) => TEST.test(filename))
		.reduce((sum, file) => sum + file.deletions, 0);
	if (deletions > MAX_TEST_DELETIONS) {
		found.push(
			`今あるテストを${deletions}行消している (${MAX_TEST_DELETIONS}行まで)`,
		);
	}
	const tested = files.some(({ filename }) => TEST.test(filename));
	const needsTest = files.some(
		({ filename }) => !TEST.test(filename) && !NO_TEST_NEEDED.test(filename),
	);
	if (needsTest && !tested) found.push("直ったことを確かめるテストがない");

	if (!CALVER.test(manifests.after.version) || released.after) {
		found.push("リリースできるバージョンに上げていない");
	}
	// 重ねてマージすると、同じバージョンの変更が2つでき、後の方を公開できない
	if (!released.before) found.push("前の変更が、まだ本番に出ていない");
	if (waiting.length > 0) {
		found.push(
			`オーナーの承認を待つPRがほかにある: ${waiting.map((n) => `#${n}`).join(", ")}`,
		);
	}

	if (behind > 0) found.push("最新の main を取り込んでいない");
	const ci = checks.filter(
		({ name, app }) => name === CI_CHECK && app?.slug === "github-actions",
	);
	if (ci.length === 0 || ci.some(({ conclusion }) => conclusion !== "success"))
		found.push("CIが成功していない");
	// 一覧は新しい順
	const demo = statuses.find(
		({ context, creator }) =>
			context === DEMO_STATUS_CONTEXT &&
			creator?.login === "github-actions[bot]",
	);
	if (demo?.state !== "success") found.push("デモが成功していない");
	return found;
}

function main() {
	const { GITHUB_REPOSITORY: repo, GITHUB_OUTPUT, PR } = process.env;
	const pull = api(`repos/${repo}/pulls/${PR}`);
	const sha = pull.head.sha;
	const manifest = (ref) =>
		JSON.parse(
			Buffer.from(
				api(`repos/${repo}/contents/package.json?ref=${ref}`).content,
				"base64",
			),
		);
	const manifests = { before: manifest("main"), after: manifest(sha) };
	const reasons = problems({
		pull,
		repo,
		files: api(`repos/${repo}/pulls/${PR}/files?per_page=100`),
		manifests,
		released: {
			before: tagExists(repo, manifests.before.version),
			after: tagExists(repo, manifests.after.version),
		},
		waiting: api(`repos/${repo}/issues?labels=${CANDIDATE_LABEL}&per_page=100`)
			.map(({ number }) => number)
			.filter((number) => number !== pull.number),
		behind: api(`repos/${repo}/compare/main...${sha}`).behind_by,
		checks: api(`repos/${repo}/commits/${sha}/check-runs?per_page=100`)
			.check_runs,
		statuses: api(`repos/${repo}/commits/${sha}/statuses?per_page=100`),
	});
	appendFileSync(
		GITHUB_OUTPUT,
		`ok=${reasons.length === 0}\nsha=${sha}\nreasons=${reasons.join(" / ").replace(/\s+/g, " ")}\n`,
	);
	console.log(reasons.length === 0 ? "マージします。" : reasons.join("\n"));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
