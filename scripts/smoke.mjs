// 配信中のアプリを利用者と同じ経路で確かめる (部屋の作成 → 2人の参加 → 投票 → 公開)。
// 使い方: node scripts/smoke.mjs <URL> [期待するバージョン]
const [, , base, expectedVersion] = process.argv;
if (!base) {
	console.error("使い方: node scripts/smoke.mjs <URL> [期待するバージョン]");
	process.exit(2);
}

const TIMEOUT_MS = 10_000;
// デプロイ直後は古いバージョンが返ることがあるので、行き渡るまで待つ
const VERSION_WAIT_MS = 60_000;

function cookieHeader(response) {
	return response.headers
		.getSetCookie()
		.map((cookie) => cookie.split(";")[0])
		.join("; ");
}

async function openHome() {
	const response = await fetch(base, {
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	if (!response.ok)
		throw new Error(`トップページが ${response.status} を返した`);
	return { body: await response.text(), cookie: cookieHeader(response) };
}

async function waitForVersion() {
	const deadline = Date.now() + VERSION_WAIT_MS;
	while (true) {
		const home = await openHome();
		if (!expectedVersion || home.body.includes(`v${expectedVersion}<`)) return;
		if (Date.now() > deadline) {
			throw new Error(`v${expectedVersion} が表示されない`);
		}
		await new Promise((resolve) => setTimeout(resolve, 3000));
	}
}

async function createRoom(cookie) {
	const response = await fetch(new URL("/rooms", base), {
		method: "POST",
		headers: { cookie, origin: new URL(base).origin },
		body: new URLSearchParams({ roomName: "release-check", hostName: "check" }),
		redirect: "manual",
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	const location = response.headers.get("location");
	if (response.status !== 303 || !location) {
		throw new Error(`部屋を作成できない (${response.status})`);
	}
	return location;
}

async function join(roomPath, cookie) {
	const url = new URL(`${roomPath}/ws`, base);
	url.protocol = url.protocol.replace("http", "ws");
	const socket = new WebSocket(url, { headers: { cookie } });
	let state;
	const waiting = new Set();
	socket.addEventListener("message", (event) => {
		const message = JSON.parse(event.data);
		if (message.type !== "state") return;
		state = message.state;
		for (const check of waiting) check();
	});
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve, { once: true });
		socket.addEventListener(
			"error",
			() => reject(new Error("WebSocket に接続できない")),
			{ once: true },
		);
	});
	return {
		send: (message) => socket.send(JSON.stringify(message)),
		close: () => socket.close(),
		until: (label, predicate) =>
			new Promise((resolve, reject) => {
				const timer = setTimeout(
					() => reject(new Error(`時間内に終わらない: ${label}`)),
					TIMEOUT_MS,
				);
				const check = () => {
					if (!state || !predicate(state)) return;
					clearTimeout(timer);
					waiting.delete(check);
					resolve();
				};
				waiting.add(check);
				check();
			}),
	};
}

try {
	await waitForVersion();
	const [host, guest] = await Promise.all([openHome(), openHome()]);
	const roomPath = await createRoom(host.cookie);
	const a = await join(roomPath, host.cookie);
	const b = await join(roomPath, guest.cookie);
	await a.until("2人の参加", (state) => state.participants.length === 2);
	a.send({ type: "vote", value: "3" });
	b.send({ type: "vote", value: "5" });
	await a.until("2人の投票", (state) =>
		state.participants.every((participant) => participant.hasVoted),
	);
	a.send({ type: "reveal" });
	await b.until(
		"投票の公開",
		(state) =>
			state.revealed &&
			state.participants
				.map((participant) => participant.vote)
				.sort()
				.join() === "3,5",
	);
	a.close();
	b.close();
	console.log(`OK: ${base}`);
	process.exit(0);
} catch (error) {
	console.error(`NG: ${error.message}`);
	process.exit(1);
}
