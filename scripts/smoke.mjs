// 配信中のアプリを利用者と同じ経路で確かめる (部屋の作成 → 2人の参加 → 投票 → 公開)。
// 使い方: node scripts/smoke.mjs <URL> [バージョン]
//   バージョンを渡すと、それが表示されるまで待つ。先頭に ! を付けると、表示されなくなるまで待つ。
const [, , base, version = ""] = process.argv;
if (!base) {
	console.error("使い方: node scripts/smoke.mjs <URL> [バージョン]");
	process.exit(2);
}

const TIMEOUT_MS = 10_000;
// デプロイ直後は古いバージョンが返ることがあるので、行き渡るまで待つ
const VERSION_WAIT_MS = 60_000;
// デプロイ直後の切断など、一時的な失敗だけで本番を巻き戻さないためのやり直し
const ATTEMPTS = 3;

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForVersion() {
	const unwanted = version.startsWith("!");
	const text = `v${version.replace("!", "")}<`;
	const deadline = Date.now() + VERSION_WAIT_MS;
	while (true) {
		const home = await openHome().catch((error) => error);
		const ready =
			!(home instanceof Error) &&
			(!version || home.body.includes(text) !== unwanted);
		if (ready) return;
		if (Date.now() > deadline) {
			throw home instanceof Error
				? home
				: new Error(`表示されるバージョンが切り替わらない (${version})`);
		}
		await sleep(3000);
	}
}

// この部屋名は、利用数に入れない目印を兼ねる (src/usage-stats.ts の CHECK_ROOM_NAME)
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
		setTimeout(
			() => reject(new Error("WebSocket が時間内につながらない")),
			TIMEOUT_MS,
		);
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

async function playRound() {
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
}

try {
	await waitForVersion();
	for (let attempt = 1; ; attempt++) {
		try {
			await playRound();
			break;
		} catch (error) {
			if (attempt === ATTEMPTS) throw error;
			console.warn(`やり直す (${attempt}回目): ${error.message}`);
			await sleep(5000);
		}
	}
	console.log(`OK: ${base}`);
	process.exit(0);
} catch (error) {
	console.error(`NG: ${error.message}`);
	process.exit(1);
}
