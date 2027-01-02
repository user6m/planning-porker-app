/**
 * 表示言語（日本語 / 英語）のメッセージ定義。
 *
 * このファイルは `src/types.ts` と同じく Worker 側 (src/) とブラウザ側 (src/client/) の
 * 両方から import される共有モジュールなので、DOM も Workers も参照しない純粋な TypeScript に保つこと。
 * Cookie の読み書きなど Worker 依存の処理は `src/locale.ts` 側に置く。
 */
import type { CardValue, ErrorCode } from "./types";

export const LOCALES = ["ja", "en"] as const;

export type Locale = (typeof LOCALES)[number];

/** Accept-Language も Cookie も判定できなかったときの言語 */
export const DEFAULT_LOCALE: Locale = "ja";

export function isLocale(value: string | undefined | null): value is Locale {
	return LOCALES.includes(value as Locale);
}

export interface Messages {
	/** 言語メニューに出すこの言語自身の名前 */
	langName: string;
	/** <html lang> と同じ言語タグ */
	htmlLang: string;
	appName: string;
	tagline: string;
	/** 本番と見分けるために、デモ環境の画面上部に出す */
	demoBadge: (version: string) => string;
	/** デモ環境を本番と思って使う人への注意 */
	demoNotice: string;
	demoProductionLink: string;
	langMenuLabel: string;
	themeMenuLabel: string;
	/** テーマメニューの選択肢。auto は OS の設定 (prefers-color-scheme) に従う */
	themeNames: { auto: string; light: string; dark: string };
	home: {
		createHeading: string;
		roomNameLabel: string;
		roomNamePlaceholder: string;
		hostNameLabel: string;
		createButton: string;
		joinHeading: string;
		joinQrHint: string;
		roomCodeLabel: string;
		roomCodePlaceholder: string;
		joinButton: string;
		missingFields: string;
		recentHeading: string;
		recentHint: (days: number) => string;
	};
	/** 入れたコードの部屋がないとき */
	notFound: {
		title: string;
		/** 試したコードを入れた見出し。英語と語順が違うので、コードを含む側に code: true を付けて順に並べる */
		heading: (roomId: string) => { text: string; code?: true }[];
		/** 続けて読む説明。狭い画面では、要素の間で折り返す */
		note: string[];
		openNew: string;
		backToTop: string;
	};
	room: {
		backToTop: string;
		/** 伏せたカードの読み上げ */
		hasVoted: string;
		/** まだ投票していない人の席 */
		notYet: string;
		progress: (voted: number, total: number) => string;
		/** 後ろに名前を並べる */
		waitingFor: string;
		waitingCount: (count: number) => string;
		everyoneVoted: string;
		people: (count: number) => string;
		spectating: string;
		/** 公開した後に退出した人の名前に添える */
		left: string;
		invite: string;
		/** 部屋に自分しかいないとき */
		inviteHint: string;
		/** 自分の表示名を出すメニューの読み上げ */
		meMenu: (name: string) => string;
		pageTitle: (roomId: string) => string;
		fallbackRoomName: (roomId: string) => string;
		roomCode: string;
		copyLink: string;
		copied: string;
		sharePrompt: string;
		displayName: string;
		spectatorOnly: string;
		me: (name: string) => string;
		reveal: string;
		/** 未投票の人がいるうちの公開ボタン */
		revealEarly: (waiting: number) => string;
		reset: string;
		/** 公開後に出す平均値のラベル。数値の票が無いときは値が "-" になる */
		average: string;
		/** 公開結果のまとめ */
		result: {
			noVoters: string;
			noVotersHint: string;
			oneVoter: string;
			oneVoterHint: string;
			noNumbers: string;
			oneNumber: (card: string) => string;
			split: string;
			splitHint: string;
			splitNeighbors: string;
			splitNeighborsHint: string;
			/** 「?」の人がいるときの案内。also は両端への案内に続けるとき、everyone は全員が「?」のとき */
			unsureHint: (count: number) => string;
			alsoUnsureHint: (count: number) => string;
			everyoneUnsureHint: string;
			/** 全員一致のときに出す、同じ数字がそろったポーカーの役の名前。count は2以上 */
			handRank: (count: number) => string;
			unanimous: string;
			sameNumbers: (card: string) => string;
			sameNumbersLeft: (card: string) => string;
			lowest: string;
			highest: string;
			nameSeparator: string;
			notVoted: (count: number) => string;
			picked: (card: string, count: number) => string;
			spectatorVotes: (count: number) => string;
			leftBeforeReveal: (count: number) => string;
		};
		/** はじめての人への説明。points は3文まで */
		firstTime: { summary: string; points: readonly string[] };
		/** 手札のそばに出す、自分の票の状況 */
		hand: {
			label: string;
			connecting: string;
			/** 狭い画面では1文を1行に出す。日本語は21字を超えると、幅320pxで3行になる */
			pick: readonly [string, string];
			afterReset: string;
			voted: (card: string) => string;
			votedSpectating: (card: string) => string;
			sending: (card: string) => string;
			offlinePick: string;
			offlineVote: (card: string) => string;
			offlineRevealed: string;
			locked: (card: string) => string;
			/** 数字でないカードに添える意味 */
			cardNotes: Partial<Record<CardValue, string>>;
			lockedNoVote: string;
			missed: (card: string) => string;
		};
		timerLabel: string;
		/** タイマーの長さの選択肢の表示 (例: 30秒, 2分) */
		timerDuration: (sec: number) => string;
		stopTimer: string;
		timeUp: string;
		qrAlt: string;
		qrCaption: string;
		connected: string;
		reconnecting: string;
		error: (message: string) => string;
	};
	/** 日ごとの利用数のページ (/stats) */
	stats: {
		heading: string;
		about: string;
		empty: string;
		date: string;
		rooms: string;
		reveals: string;
	};
	/** Durable Object から届くエラーコードの文言 */
	errors: Record<ErrorCode, string>;
	/** セッション作成時に割り当てる既定の表示名。n は 0 以上 GUEST_NAME_COUNT 未満 */
	guestName: (n: number) => string;
	/** 表示名を空にしたときのフォールバック */
	guestFallback: string;
	/** 部屋作成フォームに入れておく既定の部屋名（架空の動物園）。n は 0 以上 ROOM_NAME_COUNT 未満 */
	defaultRoomName: (n: number) => string;
}

/** 番号を一覧の長さで割った余りの要素を返す。空でない一覧にだけ使うので、必ず見つかる。 */
function pick<T>(items: readonly T[], n: number): T {
	return items[n % items.length] as T;
}

/** 人に割り当てる名前なので、日本語か英語で、けなす言葉や俗語になる動物（ブタ、サル、カモ、タコなど）は入れない。 */
const GUEST_ANIMALS = [
	{ emoji: "🐶", ja: "イヌ", en: "Dog" },
	{ emoji: "🐱", ja: "ネコ", en: "Cat" },
	{ emoji: "🐰", ja: "ウサギ", en: "Rabbit" },
	{ emoji: "🐹", ja: "ハムスター", en: "Hamster" },
	{ emoji: "🦊", ja: "キツネ", en: "Fox" },
	{ emoji: "🐻", ja: "クマ", en: "Bear" },
	{ emoji: "🐼", ja: "パンダ", en: "Panda" },
	{ emoji: "🐨", ja: "コアラ", en: "Koala" },
	{ emoji: "🐯", ja: "トラ", en: "Tiger" },
	{ emoji: "🦁", ja: "ライオン", en: "Lion" },
	{ emoji: "🐺", ja: "オオカミ", en: "Wolf" },
	{ emoji: "🦈", ja: "サメ", en: "Shark" },
	{ emoji: "🐴", ja: "ウマ", en: "Horse" },
	{ emoji: "🦓", ja: "シマウマ", en: "Zebra" },
	{ emoji: "🦒", ja: "キリン", en: "Giraffe" },
	{ emoji: "🦌", ja: "シカ", en: "Deer" },
	{ emoji: "🐫", ja: "ラクダ", en: "Camel" },
	{ emoji: "🦙", ja: "ラマ", en: "Llama" },
	{ emoji: "🦘", ja: "カンガルー", en: "Kangaroo" },
	{ emoji: "🦔", ja: "ハリネズミ", en: "Hedgehog" },
	{ emoji: "🦦", ja: "カワウソ", en: "Otter" },
	{ emoji: "🐆", ja: "ヒョウ", en: "Leopard" },
	{ emoji: "🐧", ja: "ペンギン", en: "Penguin" },
	{ emoji: "🦉", ja: "フクロウ", en: "Owl" },
	{ emoji: "🦅", ja: "ワシ", en: "Eagle" },
	{ emoji: "🦭", ja: "アザラシ", en: "Seal" },
	{ emoji: "🦢", ja: "ハクチョウ", en: "Swan" },
	{ emoji: "🦜", ja: "オウム", en: "Parrot" },
	{ emoji: "🦚", ja: "クジャク", en: "Peacock" },
	{ emoji: "🦩", ja: "フラミンゴ", en: "Flamingo" },
	{ emoji: "🐲", ja: "リュウ", en: "Dragon" },
	{ emoji: "🐬", ja: "イルカ", en: "Dolphin" },
	{ emoji: "🐢", ja: "カメ", en: "Turtle" },
	{ emoji: "🦄", ja: "ユニコーン", en: "Unicorn" },
	{ emoji: "🦑", ja: "イカ", en: "Squid" },
	{ emoji: "🦀", ja: "カニ", en: "Crab" },
	{ emoji: "🐠", ja: "ネッタイギョ", en: "Fish" },
	{ emoji: "🦋", ja: "チョウ", en: "Butterfly" },
	{ emoji: "🐞", ja: "テントウムシ", en: "Ladybug" },
	{ emoji: "🐝", ja: "ミツバチ", en: "Bee" },
] as const;

/** 動物の後に付ける2桁の数字（10〜99）の種類。同じ部屋で動物が重なっても見分けられるようにする。 */
const GUEST_SUFFIX_COUNT = 90;

/** `guestName` に渡せる番号の数（0 からこの数の手前まで、すべて違う名前になる） */
export const GUEST_NAME_COUNT = GUEST_ANIMALS.length * GUEST_SUFFIX_COUNT;

function animalGuestName(n: number, locale: Locale): string {
	const animal = pick(GUEST_ANIMALS, n);
	const suffix = 10 + Math.floor(n / GUEST_ANIMALS.length);
	return `${animal.emoji} ${animal[locale]}${suffix}`;
}

/** 実在の動物園と重ならないように、ありえない組み合わせになる言葉を選ぶ。 */
const ZOO_MOODS = [
	{ ja: "ねむたい", en: "Sleepy" },
	{ ja: "きまぐれな", en: "Whimsical" },
	{ ja: "ないしょの", en: "Hush-Hush" },
	{ ja: "さまよう", en: "Wandering" },
	{ ja: "ひかる", en: "Glowing" },
	{ ja: "ふわふわの", en: "Fluffy" },
	{ ja: "のんきな", en: "Easygoing" },
	{ ja: "わらう", en: "Laughing" },
	{ ja: "うたう", en: "Singing" },
	{ ja: "おどる", en: "Dancing" },
	{ ja: "とうめいな", en: "Invisible" },
	{ ja: "さかさまの", en: "Upside-Down" },
	{ ja: "まよなかの", en: "Midnight" },
	{ ja: "くいしんぼうの", en: "Hungry" },
	{ ja: "そらとぶ", en: "Flying" },
	{ ja: "おしゃべりな", en: "Chatty" },
	{ ja: "はずかしがりの", en: "Shy" },
] as const;

const ZOO_PLACES = [
	{ ja: "雲", en: "Cloud" },
	{ ja: "月", en: "Moon" },
	{ ja: "星", en: "Star" },
	{ ja: "島", en: "Island" },
	{ ja: "森", en: "Forest" },
	{ ja: "谷", en: "Valley" },
	{ ja: "丘", en: "Hill" },
	{ ja: "湖", en: "Lake" },
	{ ja: "城", en: "Castle" },
	{ ja: "滝", en: "Waterfall" },
	{ ja: "砂漠", en: "Desert" },
	{ ja: "火山", en: "Volcano" },
	{ ja: "洞窟", en: "Cave" },
	{ ja: "灯台", en: "Lighthouse" },
	{ ja: "風車", en: "Windmill" },
	{ ja: "汽車", en: "Train" },
	{ ja: "気球", en: "Balloon" },
	{ ja: "図書館", en: "Library" },
	{ ja: "時計台", en: "Clock Tower" },
	{ ja: "雪山", en: "Snow Mountain" },
] as const;

/** `defaultRoomName` に渡せる番号の数（0 からこの数の手前まで、すべて違う名前になる） */
export const ROOM_NAME_COUNT = ZOO_MOODS.length * ZOO_PLACES.length;

function zooWords(n: number, locale: Locale): [mood: string, place: string] {
	return [
		pick(ZOO_MOODS, n)[locale],
		pick(ZOO_PLACES, Math.floor(n / ZOO_MOODS.length))[locale],
	];
}

/** 1人だと、数を出すと名指しに見える */
const unsurePeople = (count: number) => (count === 1 ? "人" : `${count}人`);

const ja: Messages = {
	langName: "日本語",
	htmlLang: "ja",
	appName: "みつもりフラッシュ",
	tagline:
		"全員のカードを一斉に開いて見積もり、票が割れたら、誰から話を聞くかが分かります。登録不要です。",
	demoBadge: (version) => `デモ版 v${version}`,
	demoNotice:
		"お試し用の環境です。予告なく内容が変わり、データが消えることがあります。実名や社外秘の情報は入力しないでください。",
	demoProductionLink: "通常版を使う",
	langMenuLabel: "表示言語",
	themeMenuLabel: "表示テーマ",
	themeNames: { auto: "OS の設定に合わせる", light: "ライト", dark: "ダーク" },
	home: {
		createHeading: "新しい部屋を作る",
		roomNameLabel: "部屋の名前",
		roomNamePlaceholder: "例: スプリント12 見積もり",
		hostNameLabel: "あなたの表示名",
		createButton: "部屋を作成",
		joinHeading: "部屋に参加する",
		joinQrHint:
			"部屋にいる人の画面のQRコードをスキャンして参加することもできます。",
		roomCodeLabel: "部屋コード",
		roomCodePlaceholder: "例: AB12CD34",
		joinButton: "参加する",
		missingFields: "部屋の名前と表示名を入力してください",
		recentHeading: "最近開いた部屋",
		recentHint: (days) => `最後に開いてから${days}日以内の部屋です。`,
	},
	notFound: {
		title: "部屋が見つかりません",
		heading: (roomId) => [
			{ text: `「${roomId}」の`, code: true },
			{ text: "部屋が見つかりません" },
		],
		note: [
			"コードが違うか足りないか、",
			"もう消えた部屋かもしれません。",
			"直して参加するか、新しく開いてください。",
		],
		openNew: "このコードで新しい部屋を開く",
		backToTop: "トップページへ",
	},
	room: {
		backToTop: "トップへ戻る",
		hasVoted: "投票済み",
		notYet: "まだ",
		progress: (voted, total) => `投票中 ${voted} / ${total}人`,
		waitingFor: "あと: ",
		waitingCount: (count) => `あと${count}人`,
		everyoneVoted: "全員が選びました。いっせいに開きましょう。",
		people: (count) => `${count}人`,
		spectating: "観戦",
		left: "退出",
		invite: "招待",
		inviteHint: "まだあなただけです。チームの人を招待しましょう。",
		meMenu: (name) => `${name}（あなたの表示名と設定）`,
		pageTitle: (roomId) => `部屋 ${roomId} - みつもりフラッシュ`,
		fallbackRoomName: (roomId) => `部屋 ${roomId}`,
		roomCode: "部屋コード:",
		copyLink: "招待リンクをコピー",
		copied: "コピーしました！",
		sharePrompt: "このURLを共有してください",
		displayName: "表示名",
		spectatorOnly: "観戦のみ",
		me: (name) => `${name} (自分)`,
		reveal: "公開する",
		revealEarly: (waiting) => `${waiting}人を待たずに公開`,
		reset: "リセットして次へ",
		average: "平均:",
		result: {
			noVoters: "投票する人がいません",
			noVotersHint: "「観戦のみ」を外すと投票できます。",
			oneVoter: "投票する人は1人だけです",
			oneVoterHint: "ほかの人も投票すると比べられます。",
			noNumbers: "数字の票はありません",
			oneNumber: (card) => `数字の票は ${card} の1票だけ`,
			split: "票が割れました",
			splitHint: "両端の理由を聞いてみましょう。",
			splitNeighbors: "隣り合うカードで割れました",
			splitNeighborsHint: "それぞれの理由を聞いてみましょう。",
			unsureHint: (count) =>
				`「?」の${unsurePeople(count)}に、わからない点を聞きましょう。`,
			alsoUnsureHint: (count) =>
				`「?」の${unsurePeople(count)}には、わからない点を。`,
			everyoneUnsureHint: "わからない点を出し合ってみましょう。",
			handRank: (count) =>
				["ワンペア！", "スリーカード！", "フォーカード！"][count - 2] ??
				"ファイブカード！",
			unanimous: "全員一致",
			sameNumbers: (card) => `出た数字は、どれも ${card} です`,
			sameNumbersLeft: (card) => `数えた数字は、どれも ${card} です`,
			lowest: "最小",
			highest: "最大",
			nameSeparator: "、",
			notVoted: (count) => `未投票 ${count}人`,
			picked: (card, count) => `「${card}」 ${count}人`,
			spectatorVotes: (count) => `観戦者の${count}票は数えません`,
			leftBeforeReveal: (count) =>
				`公開前に抜けた${count}人の票は数えていません`,
		},
		firstTime: {
			summary: "はじめての方へ",
			points: [
				"前に見積もった作業より大変そうなら、大きい数字を選びます。",
				"分からないときの「?」と休憩の「☕」は、平均に入りません。",
				"見るだけなら、上の自分の名前を押して「観戦のみ」を選びます。",
			],
		},
		hand: {
			label: "手札",
			connecting: "接続しています…",
			pick: [
				"時間ではなく、作業の大きさで選びます。",
				"選んだ数字は、公開まで他の人に見えません。",
			],
			afterReset: "リセットされました。カードを選んでください。",
			voted: (card) => `${card} で投票済みです。公開までは変えられます。`,
			votedSpectating: (card) =>
				`${card} を選んでいますが、観戦中なので平均には入りません。`,
			sending: (card) => `${card} を送信しています…`,
			offlinePick: "切断中です。選んだカードは、つながったら送ります。",
			offlineVote: (card) => `切断中です。つながったら ${card} を送ります。`,
			offlineRevealed: "切断中です。つながると最新の状態に戻ります。",
			locked: (card) =>
				`あなたは ${card} です。リセットされると、また選べます。`,
			cardNotes: { "?": "わからない", "☕": "休憩" },
			lockedNoVote:
				"公開中は選べません。今回の票はありません。リセットされると選べます。",
			missed: (card) =>
				`公開に間に合わず、${card} は入っていません。リセットされると、また選べます。`,
		},
		timerLabel: "タイマー",
		timerDuration: (sec) => (sec < 60 ? `${sec}秒` : `${sec / 60}分`),
		stopTimer: "停止",
		timeUp: "時間切れ",
		qrAlt: "部屋の招待URLのQRコード",
		qrCaption: "スキャンして参加",
		connected: "接続中",
		reconnecting: "切断されました。再接続しています…",
		error: (message) => `エラー: ${message}`,
	},
	stats: {
		heading: "利用数",
		about:
			"日ごとの合計です。日付は日本時間で、13か月分を残します。公開は、2人以上が投票した回だけを数えます。この集計に、名前や部屋の情報は含みません。",
		empty: "まだ記録がありません。",
		date: "日付",
		rooms: "部屋の作成",
		reveals: "公開",
	},
	errors: {
		invalid_message: "メッセージの形式が不正です",
		vote_after_reveal: "公開後は投票し直せません。リセットしてください",
		invalid_card: "無効なカードです",
		invalid_timer: "タイマーの長さが不正です",
	},
	guestName: (n) => animalGuestName(n, "ja"),
	guestFallback: "ゲスト",
	defaultRoomName: (n) => `${zooWords(n, "ja").join("")}の動物園`,
};

const en: Messages = {
	langName: "English",
	htmlLang: "en",
	appName: "Point Flush",
	tagline:
		"Reveal everyone's cards at once. If estimates split, see who to ask. No sign-up.",
	demoBadge: (version) => `Demo v${version}`,
	demoNotice:
		"This is a test environment. It may change and lose data without notice. Do not enter real names or confidential information.",
	demoProductionLink: "Use the regular version",
	langMenuLabel: "Language",
	themeMenuLabel: "Theme",
	themeNames: { auto: "OS default", light: "Light", dark: "Dark" },
	home: {
		createHeading: "Create a new room",
		roomNameLabel: "Room name",
		roomNamePlaceholder: "e.g. Sprint 12 estimation",
		hostNameLabel: "Your display name",
		createButton: "Create room",
		joinHeading: "Join a room",
		joinQrHint:
			"You can also scan the QR code on the screen of anyone in the room.",
		roomCodeLabel: "Room code",
		roomCodePlaceholder: "e.g. AB12CD34",
		joinButton: "Join",
		missingFields: "Enter a room name and your display name",
		recentHeading: "Recent rooms",
		recentHint: (days) => `Rooms you opened in the last ${days} days.`,
	},
	notFound: {
		title: "Room not found",
		heading: (roomId) => [
			{ text: "No room found for" },
			{ text: `“${roomId}”`, code: true },
		],
		note: [
			"The code may be wrong or cut off,",
			"or the room may have expired.",
			"Fix the code to join, or open a new room.",
		],
		openNew: "Open a new room with this code",
		backToTop: "Go to the home page",
	},
	room: {
		backToTop: "Back to top",
		hasVoted: "Voted",
		notYet: "Not yet",
		progress: (voted, total) => `Voted ${voted} / ${total}`,
		waitingFor: "Waiting for ",
		waitingCount: (count) => `Waiting for ${count} people`,
		everyoneVoted: "Everyone has picked. Time to reveal!",
		people: (count) => `${count} ${count === 1 ? "person" : "people"}`,
		spectating: "Spectating",
		left: "has left",
		invite: "Invite",
		inviteHint: "It's just you so far. Invite your team.",
		meMenu: (name) => `${name} (your name and settings)`,
		pageTitle: (roomId) => `Room ${roomId} - Point Flush`,
		fallbackRoomName: (roomId) => `Room ${roomId}`,
		roomCode: "Room code:",
		copyLink: "Copy invite link",
		copied: "Copied!",
		sharePrompt: "Share this URL",
		displayName: "Display name",
		spectatorOnly: "Spectator only",
		me: (name) => `${name} (you)`,
		reveal: "Reveal",
		revealEarly: (waiting) => `Reveal (${waiting} to go)`,
		reset: "Reset for next vote",
		average: "Average:",
		result: {
			noVoters: "No one here is voting",
			noVotersHint: "Uncheck “Spectator only” to vote.",
			oneVoter: "Only one person is voting",
			oneVoterHint: "Once others vote, you can compare.",
			noNumbers: "No number votes",
			oneNumber: (card) => `Only one number vote: ${card}`,
			split: "Votes are split",
			splitHint: "Ask both ends for their reasons.",
			splitNeighbors: "Split between neighboring cards",
			splitNeighborsHint: "Ask each side for its reasons.",
			unsureHint: (count) =>
				`Ask the ${count === 1 ? "“?” voter" : `${count} “?” voters`} what's unclear.`,
			alsoUnsureHint: (count) =>
				`Ask the ${count === 1 ? "“?” voter" : `${count} “?” voters`} what's unclear.`,
			everyoneUnsureHint: "Share what's unclear with each other.",
			handRank: (count) =>
				["One pair!", "Three of a kind!", "Four of a kind!"][count - 2] ??
				"Five of a kind!",
			unanimous: "Unanimous",
			sameNumbers: (card) => `Every number vote is ${card}`,
			sameNumbersLeft: (card) => `Every number counted is ${card}`,
			lowest: "Lowest",
			highest: "Highest",
			nameSeparator: ", ",
			notVoted: (count) => `${count} not voted`,
			picked: (card, count) => `${count} picked ${card}`,
			spectatorVotes: (count) =>
				`${count} spectator ${count === 1 ? "vote" : "votes"} not counted`,
			leftBeforeReveal: (count) =>
				`Not counted: ${count} who left before the reveal`,
		},
		firstTime: {
			summary: "New here?",
			points: [
				"A bigger number means more work than tasks you've estimated before.",
				"“?” (not sure) and “☕” (need a break) don't count toward the average.",
				"To just watch, press your name at the top and check “Spectator only”.",
			],
		},
		hand: {
			label: "Your hand",
			connecting: "Connecting…",
			// 1文目の末尾の空白は、広い画面で2文を1行に並べるときの間
			pick: [
				"Pick by the size of the work, not time. ",
				"No one else sees your pick until the reveal.",
			],
			afterReset: "The room was reset. Pick a card.",
			voted: (card) => `You voted ${card}. You can change it until the reveal.`,
			votedSpectating: (card) =>
				`You picked ${card}, but spectators' cards don't count toward the average.`,
			sending: (card) => `Sending ${card}…`,
			offlinePick:
				"You're offline. Pick a card and it will be sent when you're back.",
			offlineVote: (card) =>
				`You're offline. Your ${card} will be sent when you're back.`,
			offlineRevealed: "You're offline. This will update when you're back.",
			locked: (card) => `You picked ${card}. You can pick again after a reset.`,
			cardNotes: { "?": "Not sure", "☕": "Break" },
			lockedNoVote:
				"Cards are locked. You have no vote this round. Pick again after a reset.",
			missed: (card) =>
				`Your ${card} missed the reveal and wasn't counted. Pick again after a reset.`,
		},
		timerLabel: "Timer",
		timerDuration: (sec) => (sec < 60 ? `${sec} sec` : `${sec / 60} min`),
		stopTimer: "Stop",
		timeUp: "Time's up",
		qrAlt: "QR code for the room invite URL",
		qrCaption: "Scan to join",
		connected: "Connected",
		reconnecting: "Disconnected. Reconnecting…",
		error: (message) => `Error: ${message}`,
	},
	stats: {
		heading: "Usage",
		about:
			"Daily totals, by date in Japan time, kept for 13 months. Reveals are counted only when two or more people voted. These totals contain no names or room details.",
		empty: "Nothing recorded yet.",
		date: "Date",
		rooms: "Rooms created",
		reveals: "Reveals",
	},
	errors: {
		invalid_message: "Invalid message format",
		vote_after_reveal: "Votes cannot be changed after reveal. Reset first.",
		invalid_card: "Invalid card",
		invalid_timer: "Invalid timer duration",
	},
	guestName: (n) => animalGuestName(n, "en"),
	guestFallback: "Guest",
	defaultRoomName: (n) => `${zooWords(n, "en").join(" ")} Zoo`,
};

export const MESSAGES: Record<Locale, Messages> = { ja, en };

/** チャットなどにリンクを貼ったときに出る題名と説明 */
export interface LinkPreview {
	title: string;
	description: string;
}

/**
 * リンクの内容を読みに来るサービスは、見る人の言語を伝えないことが多い。
 * 出し分けると片方の人が読めないので、日本語と英語を並べる。
 * 途中で省略されることも多いので、大事なことは両方の言語とも前に置く。
 */
export const LINK_PREVIEWS: Record<"home" | "room", LinkPreview> = {
	home: {
		title: `${ja.appName} / ${en.appName}`,
		description:
			"登録不要 / Estimate with no sign-up. カードを一斉に開いて見積もり、票が割れたら、誰から話を聞くかが分かります。 / Reveal estimate cards together and see whom to ask when votes split.",
	},
	room: {
		title: "チーム見積もりの招待 / Estimate with your team",
		description:
			"登録不要 / Estimate with no sign-up. カードを1枚選んで、全員で一斉に開きます。 / Pick a card, then everyone reveals together.",
	},
};

export const LINK_PREVIEW_IMAGE_ALT =
	"4人がテーブルに見積もりのカードを出している絵。3枚は5、1枚だけ13。 / Four people putting estimate cards on a table: three show 5, one shows 13.";

export function messagesFor(locale: Locale): Messages {
	return MESSAGES[locale];
}

/**
 * Accept-Language ヘッダから対応言語を選ぶ。
 * `ja,en-US;q=0.9` のように「言語タグ;q=優先度」がカンマ区切りで並ぶので、
 * q 値の高い順に見ていき、最初に見つかった対応言語を返す（対応言語が無ければ undefined）。
 */
export function negotiateLocale(
	header: string | undefined,
): Locale | undefined {
	if (!header) return undefined;

	const candidates = header
		.split(",")
		.map((part, index) => {
			const [tag = "", ...params] = part.trim().split(";");
			const q = params
				.map((p) => p.trim())
				.find((p) => p.startsWith("q="))
				?.slice(2);
			const quality = q === undefined ? 1 : Number.parseFloat(q);
			return {
				// "en-US" → "en"、"*" はどの言語でもよいという意味なので既定言語に寄せる
				lang: tag.trim().toLowerCase().split("-")[0] ?? "",
				quality: Number.isNaN(quality) ? 0 : quality,
				index,
			};
		})
		.filter((c) => c.quality > 0)
		// q が同じなら元の並び順を保つ
		.sort((a, b) => b.quality - a.quality || a.index - b.index);

	for (const { lang } of candidates) {
		if (lang === "*") return DEFAULT_LOCALE;
		if (isLocale(lang)) return lang;
	}
	return undefined;
}
