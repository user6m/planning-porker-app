import { describe, expect, it } from "vitest";
import { type Choice, reconcile } from "../src/client/my-vote";
import {
	loadChoice,
	loadSpectator,
	saveChoice,
	saveSpectator,
} from "../src/client/saved-room";

function tab() {
	const items = new Map<string, string>();
	const storage = {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
		removeItem: (key: string) => void items.delete(key),
	};
	return { items, storage: () => storage };
}

const choice: Choice = { value: "8", round: 2, confirmed: true };

/** 再読み込みすると、部屋から自分の票は消えている */
function reload(
	storage: ReturnType<typeof tab>["storage"],
	state: { round: number; revealed: boolean },
) {
	return reconcile(
		loadChoice("ROOM1", storage),
		{ ...state, myVote: null },
		true,
	);
}

describe("選んだカードの一時保存", () => {
	it("同じ回の公開前に再読み込みしたら、送り直す", () => {
		const { storage } = tab();
		saveChoice("ROOM1", choice, storage);
		expect(reload(storage, { round: 2, revealed: false })).toEqual({
			choice: { ...choice, confirmed: false },
			resend: true,
			missed: null,
		});
	});

	it("再読み込みの間にリセットか公開があれば、票を入れない", () => {
		const { storage } = tab();
		saveChoice("ROOM1", choice, storage);
		for (const state of [
			{ round: 3, revealed: false },
			{ round: 2, revealed: true },
		]) {
			expect(reload(storage, state)).toMatchObject({
				choice: null,
				resend: false,
			});
		}
	});

	it("ほかの部屋には戻さず、選択が外れたら消す", () => {
		const { items, storage } = tab();
		saveChoice("ROOM1", choice, storage);
		expect(loadChoice("ROOM2", storage)).toBeNull();
		saveChoice("ROOM1", null, storage);
		expect(items.size).toBe(0);
	});

	it("壊れた内容や、手札にないカードは使わない", () => {
		for (const saved of [
			"{",
			"null",
			'"8"',
			JSON.stringify({ ...choice, value: "999" }),
			JSON.stringify({ ...choice, round: "2" }),
			JSON.stringify({ value: "8", round: 2 }),
		]) {
			const { items, storage } = tab();
			items.set("pp-vote:ROOM1", saved);
			expect(loadChoice("ROOM1", storage)).toBeNull();
		}
	});
});

describe("「観戦のみ」の一時保存", () => {
	it("付けた状態も外した状態も、部屋ごとに残る", () => {
		const { storage } = tab();
		saveSpectator("ROOM1", true, storage);
		expect(loadSpectator("ROOM1", storage)).toBe(true);
		expect(loadSpectator("ROOM2", storage)).toBe(false);
		saveSpectator("ROOM1", false, storage);
		expect(loadSpectator("ROOM1", storage)).toBe(false);
	});
});

it("保存できないブラウザでも、エラーにしない", () => {
	const blocked = () => {
		throw new Error("SecurityError");
	};
	saveChoice("ROOM1", choice, blocked);
	saveSpectator("ROOM1", true, blocked);
	expect(loadChoice("ROOM1", blocked)).toBeNull();
	expect(loadSpectator("ROOM1", blocked)).toBe(false);
});
