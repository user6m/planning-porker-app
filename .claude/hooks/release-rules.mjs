// オーナーだけが行う操作 (マージ、本番リリース、main への push など) かどうかを判定する。
// 文書やコミットメッセージに同じ語が出てくるだけで止めないよう、コマンドを単語に分けてから調べる。
// 意図的に隠した操作までは見つけられない (docs/AUTO_RELEASE.md の「残るリスク」)。

const SEPARATORS = new Set([";", "&", "|", "\n", "(", ")"]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash"]);
/** 後ろに書かれた本当のコマンドを調べるために、読み飛ばす語 */
const WRAPPERS = new Set(
	"sudo env nohup command time exec xargs timeout npx dlx then do else if while until ! {".split(
		" ",
	),
);

/** コマンドを、引用符を外した単語の並びに分ける。$( ) と ` ` の中身も別のコマンドとして返す */
export function parse(source) {
	const text = source.replace(/\\\r?\n/g, " ");
	const commands = [];
	const heredocs = [];
	let words = [];
	let word = null;
	const endWord = () => {
		if (word !== null) words.push(word);
		word = null;
	};
	const endCommand = () => {
		endWord();
		if (words.length > 0) commands.push(words);
		words = [];
	};
	const substitution = (start) => {
		let depth = 1;
		let end = start;
		while (end < text.length && depth > 0) {
			if (text[end] === "(") depth++;
			if (text[end] === ")") depth--;
			end++;
		}
		commands.push(...parse(text.slice(start, end - 1)));
		return end;
	};
	let quote = null;
	let i = 0;
	while (i < text.length) {
		const char = text[i];
		if (quote === "'") {
			if (char === "'") quote = null;
			else word += char;
			i++;
		} else if (text.startsWith("$(", i)) {
			const end = substitution(i + 2);
			word = (word ?? "") + text.slice(i, end);
			i = end;
		} else if (char === "`") {
			const close = text.indexOf("`", i + 1);
			const end = close === -1 ? text.length : close;
			commands.push(...parse(text.slice(i + 1, end)));
			word = (word ?? "") + text.slice(i, end + 1);
			i = end + 1;
		} else if (char === "\\") {
			word = (word ?? "") + (text[i + 1] ?? "");
			i += 2;
		} else if (quote === '"') {
			if (char === '"') quote = null;
			else word += char;
			i++;
		} else if (char === "'" || char === '"') {
			quote = char;
			word ??= "";
			i++;
		} else if (char === "#" && word === null) {
			while (i < text.length && text[i] !== "\n") i++;
		} else if (text.startsWith("<<<", i)) {
			endWord();
			i += 3;
		} else if (text.startsWith("<<", i)) {
			endWord();
			const [all, delimiter] = text
				.slice(i)
				.match(/^<<-?\s*["']?([\w.-]*)["']?/);
			// シェルに渡す heredoc の中身はコマンドとして実行される
			heredocs.push({
				delimiter,
				runs: words.some((w) => SHELLS.has(name(w))),
			});
			i += all.length;
		} else if (char === "\n" && heredocs.length > 0) {
			endCommand();
			i++;
			for (const { delimiter, runs } of heredocs.splice(0)) {
				const lines = text.slice(i).split("\n");
				const last = lines.findIndex((line) => line.trim() === delimiter);
				const body = lines.slice(0, last === -1 ? lines.length : last);
				if (runs) commands.push(...parse(body.join("\n")));
				i += lines.slice(0, body.length + 1).join("\n").length + 1;
			}
		} else if (SEPARATORS.has(char)) {
			endCommand();
			i++;
		} else if (/\s/.test(char)) {
			endWord();
			i++;
		} else {
			word = (word ?? "") + char;
			i++;
		}
	}
	endCommand();
	return commands;
}

function name(word) {
	return word.split("/").pop();
}

/** 変数の代入や sudo などを除き、実際に動くコマンドから始まる並びにする */
function unwrap(words) {
	let rest = words;
	while (rest.length > 0) {
		const [first, second] = rest;
		const skip =
			/^\w+=/.test(first) ||
			/^\d+[smh]?$/.test(first) ||
			first.startsWith("-") ||
			WRAPPERS.has(name(first));
		if (skip) rest = rest.slice(1);
		else if (
			["pnpm", "npm", "yarn", "corepack"].includes(name(first)) &&
			["exec", "dlx", "pnpm", "wrangler"].includes(second)
		) {
			// pnpm wrangler ... のように exec を省いた形もある
			rest = rest.slice(second === "exec" || second === "dlx" ? 2 : 1);
		} else break;
	}
	return rest;
}

/** 値を取るオプションとその値を除いた、位置で決まる引数 */
function positionals(args, valued) {
	const found = [];
	for (let i = 0; i < args.length; i++) {
		if (valued.includes(args[i])) i++;
		else if (!args[i].startsWith("-")) found.push(args[i]);
	}
	return found;
}

function option(args, ...names) {
	for (const [i, arg] of args.entries()) {
		if (names.includes(arg)) return args[i + 1] ?? "";
		const match = names.find((n) =>
			n.startsWith("--") ? arg.startsWith(`${n}=`) : arg.startsWith(n),
		);
		if (match) return arg.slice(match.length).replace(/^=/, "");
	}
	return undefined;
}

const isMain = (branch) => /^(refs\/heads\/)?main$/.test(branch);

function git(args) {
	const start = args.findIndex(
		(arg, i) => !arg.startsWith("-") && !["-C", "-c"].includes(args[i - 1]),
	);
	const [command, ...rest] = args.slice(start);
	// 外部の人のコードを取り込むと、hook やテストを通じて実行されうる
	if (rest.some((arg) => /\bpull\/\d+\/(head|merge)\b/.test(arg))) {
		return "外部のPRのチェックアウト";
	}
	if (command !== "push") return null;
	if (rest.some((arg) => ["--all", "--mirror", "--branches"].includes(arg))) {
		return "全ブランチのpush";
	}
	const [, ...refspecs] = positionals(rest, ["-o", "--push-option"]).filter(
		(arg) => !/^\d*>/.test(arg),
	);
	const targets = refspecs.map((ref) =>
		ref.replace(/^\+/, "").split(":").pop(),
	);
	if (targets.some(isMain)) return "mainへのpush";
	// 今いるブランチは同じコマンドの中でも変わるので、省略された送り先は判定できない
	if (
		targets.length === 0 ||
		targets.some((target) => target === "HEAD" || /[$`]/.test(target))
	) {
		return "送り先のブランチ名を書かないpush (git push origin <ブランチ名> なら実行できます)";
	}
	return null;
}

/** GitHub の REST API への書き込み */
function rest(path, method, fields, workflowOf) {
	if (method === "GET") return null;
	if (/\/pulls\/[^/]+\/merge$/.test(path)) return "PRのマージ";
	if (/\/ccr\/auto_merge$/.test(path) && method !== "DELETE") {
		return "PRのマージ";
	}
	if (/\/merges$/.test(path)) return "ブランチのマージ";
	if (/\/dispatches$/.test(path)) return "ワークフローの実行";
	if (/\/pending_deployments$/.test(path)) return "本番デプロイの承認";
	const run = path.match(/\/actions\/runs\/([^/]+)\/rerun/);
	if (run) return rerun(run[1], workflowOf);
	if (/\/actions\/jobs\/[^/]+\/rerun/.test(path)) return "ワークフローの再実行";
	if (/\/git\/refs\/heads\/main$/.test(path)) return "mainの書き換え";
	if (/\/(rulesets|environments|secrets|protection)(\/|$)/.test(path)) {
		return "リポジトリの保護設定の変更";
	}
	if (/\/contents\//.test(path)) {
		const branch = fields.match(
			/\bbranch["']?\s*[=:]\s*["']?([^\s"',}]+)/,
		)?.[1];
		if (!branch || isMain(branch)) return "mainの書き換え";
	}
	return null;
}

function rerun(runId, workflowOf) {
	return /^\d+$/.test(runId ?? "") &&
		/\/(demo|ci)\.yml$/.test(workflowOf(runId))
		? null
		: "CIとデモ以外のワークフローの再実行";
}

function gh(args, workflowOf) {
	const [group, action, target] = positionals(args, [
		"-R",
		"--repo",
		"--hostname",
		"-X",
		"--method",
		"-H",
		"--header",
		"-q",
		"--jq",
		"-t",
		"--template",
	]);
	if (group === "pr" && action === "merge") return "PRのマージ";
	if (group === "pr" && action === "checkout") {
		return "外部のPRのチェックアウト";
	}
	if (group === "workflow" && action !== "list" && action !== "view") {
		return "ワークフローの実行";
	}
	if (group === "run" && action === "rerun") return rerun(target, workflowOf);
	if (["secret", "variable", "ruleset"].includes(group) && action !== "list") {
		return "リポジトリの保護設定の変更";
	}
	if (group !== "api") return null;
	const path = args
		.map((arg) => arg.replace(/^https:\/\/api\.github\.com/, ""))
		.find((arg) => /^\/?(repos\/|graphql$)/.test(arg));
	if (!path) return null;
	const fields = args.join(" ");
	const sends = args.some((arg) =>
		/^(-f|-F|--field|--raw-field|--input)/.test(arg),
	);
	if (path.endsWith("graphql")) {
		return /\bmutation\b/.test(fields) || option(args, "--input") !== undefined
			? "GraphQLでの書き込み"
			: null;
	}
	const method = option(args, "-X", "--method") ?? (sends ? "POST" : "GET");
	return rest(path.split("?")[0], method.toUpperCase(), fields, workflowOf);
}

function curl(args, workflowOf) {
	const url = args.find((arg) => /^https:\/\/api\.github\.com\//.test(arg));
	if (!url) return null;
	const sends = args.some((arg) => /^(-d|--data|--json|-T|--upload)/.test(arg));
	const method = option(args, "-X", "--request") ?? (sends ? "POST" : "GET");
	const path = url.replace("https://api.github.com", "").split("?")[0];
	if (path === "/graphql") return "GraphQLでの書き込み";
	return rest(path, method.toUpperCase(), args.join(" "), workflowOf);
}

function wrangler(args) {
	const [command, action] = positionals(args, [
		"-c",
		"--config",
		"-e",
		"--env",
	]);
	if (command === "deploy") {
		return args.includes("--dry-run") ? null : "デプロイ";
	}
	const writes =
		["rollback", "delete", "secret", "triggers"].includes(command) ||
		(command === "versions" && action !== "list" && action !== "view");
	return writes ? "Cloudflareの本番操作" : null;
}

/** 止めるべき操作ならその名前、問題なければ null。workflowOf は実行IDからワークフローのパスを返す */
export function blockedOperation(command, workflowOf) {
	for (const words of parse(command)) {
		const [program, ...args] = unwrap(words);
		const found = program && check(name(program), args, workflowOf);
		if (found) return found;
	}
	return null;
}

function check(program, args, workflowOf) {
	if (program === "eval") return blockedOperation(args.join(" "), workflowOf);
	if (SHELLS.has(program)) {
		const flag = args.findIndex((arg) => /^-\w*c$/.test(arg));
		return flag === -1
			? null
			: blockedOperation(args[flag + 1] ?? "", workflowOf);
	}
	if (program === "git") return git(args);
	if (program === "gh") return gh(args, workflowOf);
	if (program === "curl") return curl(args, workflowOf);
	if (program === "wrangler") return wrangler(args);
	if (["pnpm", "npm", "yarn"].includes(program)) {
		const [first, second] = positionals(args, ["-C", "--dir", "--prefix"]);
		return (first === "run" ? second : first) === "deploy" ? "デプロイ" : null;
	}
	return null;
}

/** GitHub の MCP サーバーのツール */
export function blockedTool(tool, input) {
	if (/merge_pull_request|auto_merge/.test(tool)) return "PRのマージ";
	if (/run_workflow|actions_run_trigger|rerun_/.test(tool)) {
		return "ワークフローの実行";
	}
	if (/push_files|create_or_update_file|delete_file/.test(tool)) {
		return !input?.branch || isMain(input.branch) ? "mainの書き換え" : null;
	}
	return null;
}
