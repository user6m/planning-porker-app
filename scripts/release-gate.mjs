// main に入ったコミットを本番へ出してよいかを判定する (docs/AUTO_RELEASE_CHECKLISTS.md の G8)。
// auto-release.yml から呼ばれ、GITHUB_OUTPUT に release / version / pr を書く。
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const CANDIDATE_LABEL = "auto-release";
export const DEMO_STATUS_CONTEXT = "demo";

/**
 * @returns release: 本番へ出すか。reason があれば、候補なのに条件を満たさず止めたことを表す
 */
export function decide({
	pull,
	owner,
	mergeTree,
	headTree,
	statuses,
	version,
	tagExists,
}) {
	const isCandidate = pull?.labels.some(({ name }) => name === CANDIDATE_LABEL);
	if (!isCandidate) return { release: false };

	const stop = (reason) => ({ release: false, reason });
	if (pull.merged_by?.login !== owner) {
		return stop("オーナー以外がマージしました。");
	}
	// 一覧は新しい順。同じ context の古い結果は見ない。
	// 誰でも書ける status を信用しないよう、demo.yml が付けたものに限る。
	const demo = statuses.find(
		({ context, creator }) =>
			context === DEMO_STATUS_CONTEXT &&
			creator?.login === "github-actions[bot]",
	);
	if (demo?.state !== "success") {
		return stop("マージした内容は、デモへのデプロイが成功していません。");
	}
	if (mergeTree !== headTree) {
		return stop("マージ後の内容が、デモで試した内容と違います。");
	}
	if (!/^\d{4}\.\d{1,2}\.\d+$/.test(version)) {
		return stop(
			`package.json のバージョン (${version}) が CalVer ではありません。`,
		);
	}
	if (tagExists) {
		return stop(`v${version} はリリース済みです。バージョンを上げてください。`);
	}
	return { release: true };
}

function api(path) {
	return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8" }));
}

function main() {
	const {
		GITHUB_REPOSITORY: repo,
		GITHUB_SHA: sha,
		GITHUB_OUTPUT,
	} = process.env;
	const found = api(`repos/${repo}/commits/${sha}/pulls`).find(
		(candidate) => candidate.merge_commit_sha === sha,
	);
	// 一覧には merged_by が含まれないので取り直す
	const pull = found && api(`repos/${repo}/pulls/${found.number}`);
	let result = { release: false };
	let version = "";
	if (pull) {
		const treeOf = (commit) =>
			api(`repos/${repo}/git/commits/${commit}`).tree.sha;
		const file = api(`repos/${repo}/contents/package.json?ref=${sha}`);
		version = JSON.parse(Buffer.from(file.content, "base64")).version;
		result = decide({
			pull,
			owner: repo.split("/")[0],
			mergeTree: treeOf(sha),
			headTree: treeOf(pull.head.sha),
			statuses: api(
				`repos/${repo}/commits/${pull.head.sha}/statuses?per_page=100`,
			),
			version,
			tagExists: api(`repos/${repo}/git/matching-refs/tags/v${version}`).some(
				({ ref }) => ref === `refs/tags/v${version}`,
			),
		});
	}
	appendFileSync(
		GITHUB_OUTPUT,
		`release=${result.release}\nversion=${version}\npr=${pull?.number ?? ""}\nreason=${result.reason ?? ""}\n`,
	);
	console.log(
		result.reason ?? (result.release ? "本番へ出します。" : "対象外です。"),
	);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
