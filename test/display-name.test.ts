import { describe, expect, it } from "vitest";
import { nameAfterSwitch } from "../src/client/display-name";

describe("表示言語を切り替えた後の表示名", () => {
	it("名前を変えていなければ、新しい言語のゲスト名にする", () => {
		expect(nameAfterSwitch("ゲスト1234", "ゲスト1234", "Guest1234")).toBe(
			"Guest1234",
		);
	});

	it("部屋で変えた名前は残す", () => {
		expect(nameAfterSwitch("花子", "ゲスト1234", "Guest1234")).toBe("花子");
	});

	it("入力欄を空にしている間も、ゲスト名で上書きしない", () => {
		expect(nameAfterSwitch("", "ゲスト1234", "Guest1234")).toBe("");
	});
});
