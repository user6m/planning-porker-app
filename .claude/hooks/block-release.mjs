// 承認の代わりになる操作を、Claude が実行する前に止める PreToolUse hook。判定は release-rules.mjs。
import { execFileSync } from "node:child_process";
import { blockedOperation, blockedTool } from "./release-rules.mjs";

try {
	let raw = "";
	for await (const chunk of process.stdin) raw += chunk;
	const { tool_name: tool, tool_input: input, cwd } = JSON.parse(raw);
	const workflowOf = (runId) =>
		execFileSync(
			"gh",
			["api", `repos/{owner}/{repo}/actions/runs/${runId}`, "--jq", ".path"],
			{ cwd, encoding: "utf8", timeout: 8000 },
		).trim();
	const operation =
		tool === "Bash"
			? blockedOperation(input.command, workflowOf)
			: blockedTool(tool, input);
	if (operation) {
		console.error(
			`止めました: ${operation}。オーナーだけが行う操作です。別の方法で実行しようとせず、必要ならオーナーに依頼してください (docs/AUTO_RELEASE.md)。`,
		);
		process.exitCode = 2;
	}
} catch (error) {
	// 終了コード 2 以外の失敗は「止めない」と解釈されるので、判定できないときも止める
	console.error(`操作を判定できないので止めました: ${error.message}`);
	process.exitCode = 2;
}
