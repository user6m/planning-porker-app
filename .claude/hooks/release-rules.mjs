// オーナーだけが行う操作 (マージ、本番リリース、main への push など) かどうかを判定する。
// 文書やコミットメッセージに同じ語が出てくるだけで止めないよう、コマンドを単語に分けてから調べる。
// 意図的に隠した操作までは見つけられない (docs/AUTO_RELEASE.md の「残るリスク」)。

const SHELLS = new Set(["bash", "sh", "zsh", "dash"]);
/** 引数を実行しないコマンド。引数に git などの語が出てきても、操作とはみなさない */
const INERT = new Set(
	"echo printf cat ls cd grep rg sed awk head tail wc sort diff mkdir touch rm cp mv test [ which type".split(
		" ",
	),
);

/**
 * コマンドを、引用符を外した単語の並びに分ける。$( ) や ` `、シェルに渡す heredoc の中身も別のコマンドとして返す。
 * 読みきれなければ例外を投げる (分け方がずれたまま続けると、後ろのコマンドを見落とすため)。
 */
export function parse(source) {
	const commands = [];
	new Parser(source.replace(/\\\r?\n/g, " "), commands).run(0, null);
	return commands;
}

class Parser {
	constructor(text, commands) {
		this.text = text;
		this.commands = commands;
	}

	/** start から読み、close (閉じ括弧など) の次の位置を返す。close が null なら最後まで読む */
	run(start, close) {
		const { text, commands } = this;
		let i = start;
		let words = [];
		let word = null;
		let skipWord = false;
		let heredocs = [];
		let lineStart = commands.length;
		const append = (part) => {
			word = (word ?? "") + part;
		};
		const endWord = () => {
			if (word !== null && !skipWord) words.push(word);
			if (word !== null) skipWord = false;
			word = null;
		};
		const endCommand = () => {
			endWord();
			skipWord = false;
			if (words.length > 0) commands.push(words);
			words = [];
		};
		const nested = (from, end) => {
			const next = this.run(from, end);
			append(text.slice(i, next));
			i = next;
		};

		while (i < text.length) {
			const char = text[i];
			if (char === close) {
				if (heredocs.length > 0) throw new Error("heredoc が閉じていない");
				endCommand();
				return i + 1;
			}
			if (char === "'") {
				const end = text.indexOf("'", i + 1);
				if (end === -1) throw new Error("引用符が閉じていない");
				append(text.slice(i + 1, end));
				i = end + 1;
			} else if (char === '"') {
				append("");
				i = this.doubleQuoted(i + 1, append);
			} else if (text.startsWith("$((", i) || text.startsWith("((", i)) {
				const end = text.indexOf("))", i);
				if (end === -1) throw new Error("計算式が閉じていない");
				append(text.slice(i, end + 2));
				i = end + 2;
			} else if (/^(\$|<|>)\(/.test(text.slice(i, i + 2))) {
				nested(i + 2, ")");
			} else if (char === "`") {
				nested(i + 1, "`");
			} else if (char === "(") {
				endCommand();
				i = this.run(i + 1, ")");
			} else if (char === "\\") {
				append(text[i + 1] ?? "");
				i += 2;
			} else if (char === "#" && word === null) {
				while (i < text.length && text[i] !== "\n") i++;
			} else if (
				/^<<-?(?!<)/.test(text.slice(i, i + 3)) &&
				text[i + 2] !== "<"
			) {
				endWord();
				const [all, quoted, bare] = text
					.slice(i)
					.match(/^<<-?[ \t]*(?:(["'].*?["'])|([^\s;&|<>()]+))/) ?? [""];
				if (!all) throw new Error("heredoc の区切りを読めない");
				heredocs.push(quoted?.slice(1, -1) ?? bare.replace(/\\/g, ""));
				i += all.length;
			} else if (char === "<" || char === ">") {
				// 2>&1 の 2 は引数ではなく、リダイレクトの一部
				if (/^\d+$/.test(word ?? "")) word = null;
				endWord();
				i += text.slice(i).match(/^[<>]+[&|]?/)[0].length;
				skipWord = true;
			} else if (
				char === "\n" ||
				char === ";" ||
				char === "&" ||
				char === "|"
			) {
				endCommand();
				i++;
				if (char !== "\n") continue;
				const line = commands.slice(lineStart);
				const runs = line.some((c) => c.some((w) => SHELLS.has(name(w))));
				for (const delimiter of heredocs) i = this.heredoc(i, delimiter, runs);
				heredocs = [];
				lineStart = commands.length;
			} else if (/\s/.test(char)) {
				endWord();
				i++;
			} else {
				append(char);
				i++;
			}
		}
		if (close !== null) throw new Error("括弧が閉じていない");
		if (heredocs.length > 0) throw new Error("heredoc が閉じていない");
		endCommand();
		return i;
	}

	doubleQuoted(start, append) {
		const { text } = this;
		let i = start;
		while (i < text.length) {
			if (text[i] === '"') return i + 1;
			if (text[i] === "\\") {
				append(text[i + 1] ?? "");
				i += 2;
			} else if (text.startsWith("$(", i) && text[i + 2] !== "(") {
				const next = this.run(i + 2, ")");
				append(text.slice(i, next));
				i = next;
			} else if (text[i] === "`") {
				const next = this.run(i + 1, "`");
				append(text.slice(i, next));
				i = next;
			} else {
				append(text[i]);
				i++;
			}
		}
		throw new Error("引用符が閉じていない");
	}

	heredoc(start, delimiter, runs) {
		const lines = this.text.slice(start).split("\n");
		const last = lines.findIndex((line) => line.trim() === delimiter);
		if (last === -1) throw new Error("heredoc が閉じていない");
		const body = lines.slice(0, last).join("\n");
		if (runs) this.commands.push(...parse(body));
		return Math.min(
			start + lines.slice(0, last + 1).join("\n").length + 1,
			this.text.length,
		);
	}
}

function name(word) {
	return word.split("/").pop();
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

const branchName = (ref) => ref.replace(/^(refs\/)?heads\//, "");
const isMain = (branch) => branchName(branch) === "main";

function git(args) {
	const start = args.findIndex(
		(arg, i) => !arg.startsWith("-") && !["-C", "-c"].includes(args[i - 1]),
	);
	const [command, ...rest] = start === -1 ? [] : args.slice(start);
	const [first, second, third] = positionals(rest, []);
	// 外部の人のコードを取り込むと、hook やテストを通じて実行されうる
	const outside =
		(["fetch", "pull"].includes(command) &&
			(/:|^\.{0,2}\//.test(first ?? "") ||
				rest.some((arg) => /\bpull\/\S+\/(head|merge)\b/.test(arg)))) ||
		(command === "remote" &&
			["add", "set-url"].includes(first) &&
			second &&
			third);
	if (outside) return "外部のコードの取り込み";
	if (command !== "push") return null;
	if (rest.some((arg) => ["--all", "--mirror", "--branches"].includes(arg))) {
		return "全ブランチのpush";
	}
	const [, ...refspecs] = positionals(rest, ["-o", "--push-option"]);
	const targets = refspecs.map((ref) =>
		branchName(ref.replace(/^\+/, "").split(":").pop()),
	);
	if (targets.includes("main")) return "mainへのpush";
	// 省略や変数の送り先は、実行するまで分からない。名前だと分かるものだけを通す
	const clear = targets.every((t) => t !== "HEAD" && /^\w[\w./-]*$/.test(t));
	return targets.length > 0 && clear
		? null
		: "送り先のブランチ名を書かないpush (git push origin <ブランチ名> なら実行できます)";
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
		return "外部のコードの取り込み";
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
		// ファイルや標準入力から渡すと、中身を確かめられない
		return /\bmutation\b|=@|--input/.test(fields)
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
		const first = words.find((word) => !/^\w+=/.test(word));
		if (!first || INERT.has(name(first))) continue;
		// sudo や env、pnpm exec などを挟む書き方は多いので、先頭に限らず並びの中から探す
		for (const [i, word] of words.entries()) {
			const found = check(name(word), words.slice(i + 1), workflowOf);
			if (found) return found;
		}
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
		const [first, second] = positionals(args, [
			"-C",
			"--dir",
			"--prefix",
			"-F",
			"--filter",
		]);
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
