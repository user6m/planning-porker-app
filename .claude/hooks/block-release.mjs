// 承認の代わりになる操作 (マージ、本番リリース、main への push) を Claude が実行する前に止める。
// 決まった形の操作だけを見分けるので、すべての抜け道をふさぐものではない (docs/AUTO_RELEASE.md の「残るリスク」)。
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const RULES = [
	[/\bgh\s+pr\s+merge\b/, "PRのマージ"],
	[/\bpulls\/[^\s/]+\/(merge|ccr\/auto_merge)\b/, "PRのマージ"],
	[/\b(mergePullRequest|enablePullRequestAutoMerge)\b/, "PRのマージ"],
	[/\brepos\/\S+\/merges\b/, "ブランチのマージ"],
	[/\bgh\s+workflow\s+run\b.*release/i, "Releaseの実行"],
	[/\bworkflows\/[^\s/]*release[^\s/]*\/dispatches\b/i, "Releaseの実行"],
	[/\bpending_deployments\b/, "本番デプロイの承認"],
	[/\bgit\/refs\/heads\/main\b/, "mainの書き換え"],
	[
		/\bgit\s[^;&|\n]*\bpush\b[^;&|\n]*[\s:/+"']main(?=["'\s;&|]|$)/,
		"mainへのpush",
	],
	[/\b(pnpm|npm|yarn)\s+(run\s+)?deploy\b/, "デプロイ"],
	[
		/\bwrangler\s+(rollback|delete|secret|versions\s+(deploy|secret))\b/,
		"Cloudflareの本番操作",
	],
];

/** 止めるべき操作ならその名前、問題なければ null */
export function blockedOperation(command, currentBranch) {
	for (const [pattern, name] of RULES) {
		if (pattern.test(command)) return name;
	}
	for (const part of command.split(/[;&|\n]+/)) {
		if (/\bwrangler\s+deploy\b/.test(part) && !/\s--dry-run\b/.test(part)) {
			return "デプロイ";
		}
		// 送り先を書かない push は、今いるブランチへ送られる
		if (currentBranch === "main" && /\bgit\s+push\b/.test(part)) {
			const targets = part
				.replace(/^.*?\bpush\b/, "")
				.trim()
				.split(/\s+/)
				.filter((word) => word && !word.startsWith("-"));
			if (targets.length < 2 || targets[1] === "HEAD") return "mainへのpush";
		}
		const writesContents =
			/\bcontents\//.test(part) &&
			/(-X\s*|--method[\s=])(PUT|DELETE)\b/i.test(part);
		if (writesContents && !/\bbranch=(?!main\b)\S+/.test(part)) {
			return "mainの書き換え";
		}
	}
	return null;
}

function currentBranch(cwd) {
	try {
		return execFileSync("git", ["branch", "--show-current"], {
			cwd,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
	} catch {
		return "";
	}
}

async function main() {
	let raw = "";
	for await (const chunk of process.stdin) raw += chunk;
	const { tool_name: tool, tool_input: input, cwd } = JSON.parse(raw);
	const name =
		tool === "Bash"
			? blockedOperation(input.command, currentBranch(cwd))
			: "PRのマージ";
	if (!name) return;
	console.error(
		`${name}はオーナーだけが行う操作なので止めました。別の方法で実行しようとせず、必要ならオーナーに依頼してください (docs/AUTO_RELEASE.md)。`,
	);
	process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	// 終了コード 2 以外の失敗は「止めない」と解釈されるので、判定できないときも止める
	main().catch((error) => {
		console.error(`操作を判定できないので止めました: ${error.message}`);
		process.exit(2);
	});
}
