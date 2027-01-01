/**
 * 表示言語を切り替えた後に使う表示名を返す。DOM に依存しない。
 * サーバーはゲスト名を新しい言語に訳すが、この部屋で変えた名前がまだ届いていないことがあるので、変えていたらそちらを残す。
 *
 * @param current 今の表示名
 * @param before 切り替える前に、サーバーから渡されていた名前
 * @param after 切り替えた後に、サーバーから渡された名前
 */
export function nameAfterSwitch(
	current: string,
	before: string,
	after: string,
): string {
	return current === before ? after : current;
}
