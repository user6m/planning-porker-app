import { describe, expect, it } from "vitest";
import { LOCALES, messagesFor } from "../src/i18n";

describe("はじめての人への説明", () => {
	it("日本語の案内は、幅320pxで1文が1行に収まる長さにする", () => {
		const { pick } = messagesFor("ja").room.hand;
		expect(pick).toHaveLength(2);
		for (const sentence of pick) {
			expect([...sentence].length).toBeLessThanOrEqual(21);
		}
	});

	it.each(LOCALES)(
		"平均に入らないカードと観戦の場所を、3文までで伝える (%s)",
		(locale) => {
			const { room } = messagesFor(locale);
			const { points } = room.firstTime;
			expect(points.length).toBeLessThanOrEqual(3);
			const text = points.join("\n");
			expect(text).toContain("☕");
			// メニューの名前を変えたら、説明も直す
			expect(text).toContain(room.spectatorOnly);
		},
	);
});
