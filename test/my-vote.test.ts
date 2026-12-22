import { describe, expect, it } from "vitest";
import { type Choice, reconcile } from "../src/client/my-vote";

const choice = (confirmed: boolean): Choice => ({
	value: "5",
	round: 1,
	confirmed,
});
const voting = { round: 1, revealed: false, myVote: null };

describe("reconcile", () => {
	it("ほかの人のリセットで回が変わったら、選択を外す", () => {
		for (const reconnected of [false, true]) {
			expect(
				reconcile(choice(true), { ...voting, round: 2 }, reconnected),
			).toEqual({ choice: null, resend: false, missed: null });
		}
	});

	it("公開後は、記録された票に合わせ、送り直さない", () => {
		const revealed = { ...voting, revealed: true };
		expect(reconcile(choice(true), revealed, true)).toEqual({
			choice: null,
			resend: false,
			missed: null,
		});
		expect(
			reconcile(choice(false), { ...revealed, myVote: "3" }, true).choice
				?.value,
		).toBe("3");
	});

	it("公開前に送れなかったカードだけを、間に合わなかったと伝える", () => {
		const revealed = { ...voting, revealed: true };
		expect(reconcile(choice(false), revealed, false).missed).toBe("5");
		expect(
			reconcile(choice(false), { ...revealed, myVote: "5" }, true).missed,
		).toBeNull();
		expect(
			reconcile(choice(false), { ...revealed, round: 2 }, true).missed,
		).toBeNull();
	});

	it("同じ回に戻って票が消えていたら、送り直す", () => {
		expect(reconcile(choice(true), voting, true)).toEqual({
			choice: choice(false),
			resend: true,
			missed: null,
		});
	});

	it("切断中に選び直したカードは、残っていた票より優先する", () => {
		const result = reconcile(choice(false), { ...voting, myVote: "3" }, true);
		expect(result).toEqual({
			choice: choice(false),
			resend: true,
			missed: null,
		});
	});

	it("送った票が記録されるまでは、選択を保つ", () => {
		expect(reconcile(choice(false), voting, false)).toEqual({
			choice: choice(false),
			resend: false,
			missed: null,
		});
		expect(
			reconcile(choice(false), { ...voting, myVote: "5" }, false).choice,
		).toEqual(choice(true));
	});

	it("同じ人の別のタブで選び直したら、それに合わせる", () => {
		expect(
			reconcile(choice(true), { ...voting, myVote: "8" }, false).choice?.value,
		).toBe("8");
	});
});
