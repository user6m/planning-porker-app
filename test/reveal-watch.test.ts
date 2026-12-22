import { describe, expect, it } from "vitest";
import {
	lostVotes,
	type RevealWatch,
	watchReveal,
} from "../src/client/reveal-watch";
import type { CardValue } from "../src/types";

const person = (id: string, vote: CardValue | null, isSpectator = false) => ({
	id,
	vote,
	isSpectator,
});
const everyone = [
	person("a", "5"),
	person("b", "13"),
	person("c", null),
	person("d", "8", true),
];
const open = (round = 1) => ({ round, revealed: false, participants: [] });
const revealed = (participants = everyone, round = 1) => ({
	round,
	revealed: true,
	participants,
});

/** 届いた状態を順に見せる。"切断" の次は、新しい接続の最初の状態として扱う */
function watch(...events: (ReturnType<typeof revealed> | "切断")[]) {
	let result: RevealWatch | null = null;
	let first = true;
	for (const event of events) {
		if (event === "切断") {
			first = true;
			continue;
		}
		result = watchReveal(result, event, first);
		first = false;
	}
	return result;
}

describe("公開を見届けた画面", () => {
	it("退出した人と、票が消えた人を数える", () => {
		const seen = watch(open(), revealed());
		expect(lostVotes(seen, everyone)).toBe(0);
		expect(lostVotes(seen, [person("a", "5")])).toBe(1);
		expect(lostVotes(seen, [person("a", null), person("b", "13")])).toBe(1);
	});

	it("観戦者や未投票の人が抜けても、観戦に替えただけでも数えない", () => {
		const seen = watch(open(), revealed());
		expect(lostVotes(seen, [person("a", "5"), person("b", "13", true)])).toBe(
			0,
		);
	});

	it("公開後に切断して戻っても、公開時の票と比べる", () => {
		const left = [person("a", "5")];
		const seen = watch(open(), revealed(), "切断", revealed(left));
		expect(lostVotes(seen, left)).toBe(1);
	});
});

describe("公開を見届けていない画面では、抜けた票の数が分からない", () => {
	const left = [person("a", "5")];

	it("公開後に開いた", () => {
		expect(lostVotes(watch(revealed(left)), left)).toBeNull();
	});

	it("切断中に公開された", () => {
		const seen = watch(open(), "切断", revealed(left), revealed(left));
		expect(lostVotes(seen, left)).toBeNull();
	});

	it("切断中に、リセットと次の公開があった", () => {
		const seen = watch(open(), revealed(), "切断", revealed(left, 2));
		expect(lostVotes(seen, left)).toBeNull();
	});

	it("次の回の公開を見れば、また数えられる", () => {
		const seen = watch(revealed(left), open(2), revealed(left, 2));
		expect(lostVotes(seen, left)).toBe(0);
	});
});
