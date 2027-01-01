/**
 * 表示名を覚えている Cookie を書き換える通信。
 * 名前の保存と言語の切り替えは、どちらも応答で同じ Cookie を丸ごと書き換えるので、
 * 重なると後から届いた古い名前が残る。必ず1つずつ送る。
 */
const TIMEOUT_MS = 10_000;

let last: Promise<unknown> = Promise.resolve();
let latestName = "";

/** 前の通信が終わってから送る。通信できなければ例外を投げる */
export function fetchInTurn(
	input: string,
	init: RequestInit = {},
): Promise<Response> {
	const response = last.then(() =>
		fetch(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }),
	);
	last = response.catch(() => {});
	return response;
}

/**
 * 部屋の中で変えた表示名を、次に開く部屋でも使えるように残す。
 * 残せなくても、今の部屋では変えた名前のまま使えるので、失敗は知らせない。
 */
export function saveName(name: string): void {
	latestName = name;
	last = last.then(async () => {
		// 待っている間に、さらに変わっていたら送らない
		if (name !== latestName) return;
		await fetch("/session/name", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ name }),
			signal: AbortSignal.timeout(TIMEOUT_MS),
			// 名前を変えてすぐページを離れても、送り終える
			keepalive: true,
		}).catch(() => {});
	});
}
