// main に入ったコミットを本番へ出してよいかを判定する (docs/AUTO_RELEASE_CHECKLISTS.md の G8)。
// auto-release.yml から呼ばれ、GITHUB_OUTPUT に release / version / pr を書く。
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const CANDIDATE_LABEL = "auto-release";
export const DEMO_STATUS_CONTEXT = "demo";
export const CALVER = /^\d{4}\.\d{1,2}\.\d+$/;

// 配信される内容に影響しないファイル。候補の承認待ちの間に、手順や方針のPRを先にマージできるようにする。
const NOT_DEPLOYED = /^(docs\/|\.claude\/|[^/]+\.md$)/;

/** 2つのツリーの間で違う、配信内容に関わるファイル */
export function changedFiles(before, after) {
	const list = (tree) =>
		new Map(
			tree
				.filter(({ type, path }) => type !== "tree" && !NOT_DEPLOYED.test(path))
				.map(({ path, sha, mode }) => [path, `${mode} ${sha}`]),
		);
	const [a, b] = [list(before), list(after)];
	return [...new Set([...a.keys(), ...b.keys()])].filter(
		(path) => a.get(path) !== b.get(path),
	);
}

/**
 * マージコミットに対応するPR。まとめPRをマージすると、取り込んだPRも同じコミットでマージ済みになりうるので、
 * 候補のラベルが付いたものを優先する。候補が2つ以上あれば、どれのデモと比べるべきか決められないので例外を投げる。
 */
export function mergedPull(pulls, sha) {
	const merged = pulls.filter((pull) => pull.merge_commit_sha === sha);
	const candidates = merged.filter(({ labels }) =>
		labels.some(({ name }) => name === CANDIDATE_LABEL),
	);
	if (candidates.length > 1) {
		throw new Error(
			`候補のPRが2つ以上あります: ${candidates.map(({ number }) => `#${number}`).join(", ")}`,
		);
	}
	return candidates[0] ?? merged[0];
}

export function tagExists(repo, version) {
	return api(`repos/${repo}/git/matching-refs/tags/v${version}`).some(
		({ ref }) => ref === `refs/tags/v${version}`,
	);
}

/**
 * small-fix.yml から始めたときは、マージしたコミットを必ず公開する。
 * 対象外のまま静かに終わると、マージしたのに公開されていないことに誰も気づけない。
 */
export function requireMerged(result, { sha, expected }) {
	if (!expected) return result;
	if (sha !== expected) {
		return {
			release: false,
			reason: "公開を始める前に、main へ別の変更が入りました。",
		};
	}
	return result.release || result.reason
		? result
		: { release: false, reason: "マージしたPRが見つかりません。" };
}

/**
 * @returns release: 本番へ出すか。reason があれば、候補なのに条件を満たさず止めたことを表す
 */
export function decide({ pull, owner, changes, statuses, version, tagExists }) {
	const isCandidate = pull?.labels.some(({ name }) => name === CANDIDATE_LABEL);
	if (!isCandidate) return { release: false };

	const stop = (reason) => ({ release: false, reason });
	// small-fix.yml は、条件を確かめたPRだけを GITHUB_TOKEN でマージする
	const isSmallFix =
		pull.merged_by?.login === "github-actions[bot]" &&
		pull.labels.some(({ name }) => name === "small-fix");
	if (pull.merged_by?.login !== owner && !isSmallFix) {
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
	if (changes.length > 0) {
		return stop(
			`マージ後の内容が、デモで試した内容と違います: ${changes.slice(0, 5).join(", ")}`,
		);
	}
	if (!CALVER.test(version)) {
		return stop(
			`package.json のバージョン (${version}) が CalVer ではありません。`,
		);
	}
	if (tagExists) {
		return stop(`v${version} はリリース済みです。バージョンを上げてください。`);
	}
	return { release: true };
}

export function api(path) {
	return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8" }));
}

function main() {
	const {
		GITHUB_REPOSITORY: repo,
		GITHUB_SHA: sha,
		GITHUB_OUTPUT,
		MERGED_SHA: expected,
	} = process.env;
	const found = mergedPull(api(`repos/${repo}/commits/${sha}/pulls`), sha);
	// 一覧には merged_by が含まれないので取り直す
	const pull = found && api(`repos/${repo}/pulls/${found.number}`);
	let result = { release: false };
	let version = "";
	if (pull) {
		const treeOf = (commit) => {
			const { tree, truncated } = api(
				`repos/${repo}/git/trees/${commit}?recursive=1`,
			);
			if (truncated) throw new Error("ファイルが多すぎて比べられない");
			return tree;
		};
		const file = api(`repos/${repo}/contents/package.json?ref=${sha}`);
		version = JSON.parse(Buffer.from(file.content, "base64")).version;
		result = decide({
			pull,
			owner: repo.split("/")[0],
			changes: changedFiles(treeOf(pull.head.sha), treeOf(sha)),
			statuses: api(
				`repos/${repo}/commits/${pull.head.sha}/statuses?per_page=100`,
			),
			version,
			tagExists: tagExists(repo, version),
		});
	}
	result = requireMerged(result, { sha, expected });
	// version は候補の package.json、reason はファイル名を含む。改行で別の出力を作られないようにする
	const outputs = {
		release: result.release,
		version: CALVER.test(version) ? version : "",
		pr: pull?.number ?? "",
		reason: (result.reason ?? "").replace(/\s+/g, " "),
	};
	appendFileSync(
		GITHUB_OUTPUT,
		Object.entries(outputs)
			.map(([key, value]) => `${key}=${value}\n`)
			.join(""),
	);
	console.log(
		result.reason ?? (result.release ? "本番へ出します。" : "対象外です。"),
	);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
