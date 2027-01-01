/**
 * 部屋の中で変えた表示名を、このブラウザの Cookie に残す。次に開く部屋でも同じ名前になる。
 * 残せなくても、今の部屋では変えた名前のまま使えるので、失敗は知らせない。
 */
let saving = Promise.resolve();
let latest = "";

export function saveName(name: string): void {
	latest = name;
	// 続けて変えたときに、古い名前の応答が後から届いて上書きしないよう、1つずつ送る
	saving = saving.then(async () => {
		if (name !== latest) return;
		await fetch("/session/name", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ name }),
			// 名前を変えてすぐページを離れても、送り終える
			keepalive: true,
		}).catch(() => {});
	});
}
