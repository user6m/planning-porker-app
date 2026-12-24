import { describe, expect, it } from "vitest";
import {
	GUEST_NAME_COUNT,
	LOCALES,
	messagesFor,
	ROOM_NAME_COUNT,
} from "../src/i18n";

describe.each(LOCALES)("既定の名前 (%s)", (locale) => {
	const { guestName, defaultRoomName } = messagesFor(locale);

	it("表示名は、どの番号でも違う名前になり、入力欄の上限に収まる", () => {
		const names = Array.from({ length: GUEST_NAME_COUNT }, (_, n) =>
			guestName(n),
		);
		expect(new Set(names).size).toBe(GUEST_NAME_COUNT);
		expect(Math.max(...names.map((name) => name.length))).toBeLessThanOrEqual(
			40,
		);
	});

	it("部屋名は、どの番号でも違う名前になる", () => {
		const names = Array.from({ length: ROOM_NAME_COUNT }, (_, n) =>
			defaultRoomName(n),
		);
		expect(new Set(names).size).toBe(ROOM_NAME_COUNT);
	});
});

it("表示言語が違っても、同じ番号なら同じ動物と数字になる", () => {
	expect(messagesFor("ja").guestName(6)).toBe("🐼 パンダ10");
	expect(messagesFor("en").guestName(6)).toBe("🐼 Panda10");
	expect(messagesFor("ja").defaultRoomName(0)).toBe("ねむたい雲の動物園");
	expect(messagesFor("en").defaultRoomName(0)).toBe("Sleepy Cloud Zoo");
});
