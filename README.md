# みつもりフラッシュ（Point Flush）

カードを一斉に開いて、チームで見積もりポイントを出し合うWebアプリです。スクラムポーカーと呼ばれる見積もり方法に使えます。

- 🌐 プラットフォーム: Webブラウザ（PC/スマホ対応）。画面はサーバー側 `hono/jsx`・ブラウザ側 `hono/jsx/dom` の TSX 関数コンポーネントで、ブラウザ側だけ [Vite](https://vite.dev/) でバンドル
- ☁️ デプロイ先: [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- 🔤 言語: TypeScript
- 🧩 フレームワーク: [Hono](https://hono.dev/)
- 🗄️ データストア: [Durable Objects](https://developers.cloudflare.com/durable-objects/)（部屋の状態）+ 署名付きCookie（ユーザー識別）
- 🌍 表示言語: 日本語 / 英語（ブラウザの言語設定で自動判別、右上のボタンでいつでも切り替え）
- 🔗 公開URL: https://point-flush.te0.workers.dev/ （登録不要ですぐ使えます）

## なぜこの構成か

このアプリの使われ方は「少人数が短時間だけ部屋に集まり、リアルタイムに状態を同期する」典型的な
ワークロードです。これはD1やKVのような汎用データベースより、**部屋ごとに1つのインスタンスが
状態とWebSocket接続をまとめて持てる Durable Objects** と相性が良いため採用しました。
DBのトランザクションやポーリングなしに、投票の競合を防ぎつつ即座に全員へブロードキャストできます。

ユーザー識別（表示名など）はログイン機能を作らずに済ませたいので、サーバー側に何も保存しない
**HMAC署名付きCookie**で実現しています。

> 🎓 この2つの「セッション」の実装について詳しく学びたい方は [docs/SESSION.md](docs/SESSION.md) を参照してください。

## 使い方

上記の[公開URL](https://point-flush.te0.workers.dev/)にアクセスするか、後述の手順でローカル/自前環境を用意してください。

1. トップページで部屋の名前と自分の表示名を入力して「部屋を作成」（どちらも最初から入っている「ねむたい雲の動物園」「🐼 パンダ27」のような名前のままでも使えます）
2. 発行された部屋コード付きのURLをチームに共有
3. 各自カードを選んで見積もりを入力 → ファシリテーターが「公開する」を押すと全員の投票が一斉に表示される
4. 議論後、「リセット」で次のissueの見積もりへ

見積もりの時間を区切りたいときは、「公開する」の行にある「⏱ タイマー」から長さ（30秒〜5分）を選ぶと、
部屋の全員の画面で同じカウントダウンが始まります。誰でも ✕ で止められ、「公開する」「リセット」でも止まります。

参加用のQRコードは「QRコードを表示」を開くと出てきます。

画面の表示言語は日本語と英語に対応しています。初回はブラウザの言語設定（`Accept-Language`）から自動で選ばれ、
画面右上のボタンで切り替えられます。部屋の中で切り替えても、選んだカードや表示名はそのまま残ります。
選んだ言語は Cookie (`pp_lang`) に保存されるので、次回以降もそのまま使えます。
トップページは、URLで言語を指定して人に渡せます（英語: `/?lang=en`、日本語: `/?lang=ja`）。開いた人が前に選んだ言語は変わりません。
言語を選んだことがない人がそのページから部屋を作ると、部屋もその言語で開くように、Cookieに保存します。

一度開いた部屋は、最後に開いてから14日間トップページの「最近開いた部屋」に表示されます（最大5件、Cookie `pp_recent` に保存）。
部屋は全員が抜けたあとでも同じ部屋を再利用でき、最後に使われてから30日間誰も使わなかった部屋は自動的に削除されます。

## セットアップ

```bash
pnpm install
```

### 開発サーバーの起動

```bash
pnpm dev
```

`http://localhost:8787` で起動します。`pnpm dev` は次のことを行います。

1. `vite build` を1回実行し、ブラウザ側バンドル（`src/client/` → `dist/app.js`, `dist/corner-controls.js`）と `public/style.css` のコピーを `dist/` に生成
2. `vite build --watch` と [wrangler dev](https://developers.cloudflare.com/workers/wrangler/commands/#dev) を並行起動（Ctrl-C で両方止まります）

`dist/` は git 管理外で、`wrangler.jsonc` の `assets.directory` として Workers Static Assets の配信元になります。
Worker 本体（`src/index.ts` など）は従来どおり wrangler がバンドルします。`vite.config.ts` を変更したときは `pnpm dev` を再起動してください。
単発でブラウザ側だけビルドしたい場合は `pnpm build` を実行します。

ローカル開発用の `SESSION_SECRET` は、git管理対象外の `.dev.vars` ファイルに以下のように設定します
（`wrangler dev` がここから自動で読み込みます）。

```
SESSION_SECRET=dev-only-secret-change-me
```

### 型チェック / Lint

```bash
pnpm typecheck
pnpm lint
pnpm fix   # 自動修正
```

`pnpm typecheck` は `tsconfig.json`（Worker・テスト、DOM の型なし）と `src/client/tsconfig.json`（ブラウザ側、DOM の型あり）の両方を検査します。

### テスト

```bash
pnpm test
```

[`@cloudflare/vitest-pool-workers`](https://developers.cloudflare.com/workers/testing/vitest-integration/) を使い、
実際のWorkersランタイム(Miniflare)上でDurable Objectとルーティングをテストしています。
`dist/` が無くてもテストは実行できます（テスト用の Miniflare はアセットディレクトリの存在を検証しません）。

## デプロイ

```bash
pnpm deploy
```

`pnpm deploy` は `vite build` でブラウザ側バンドルを生成してから `wrangler deploy --minify` を実行します。
`wrangler deploy` を直接実行する場合は、先に `pnpm build` で `dist/` を作ってください（無いと起動時にエラーになります）。

初回デプロイ前に、Cookie署名用のシークレットを本番用の値で設定してください。

```bash
pnpm exec wrangler secret put SESSION_SECRET
```

`wrangler.jsonc` には `SESSION_SECRET` を `vars` として書かないでください。書いてしまうと、
デプロイのたびにその平文の値でシークレットが上書きされてしまいます。

## CI/CD

GitHub Actionsで以下を自動化しています。ワークフローはCIとリリース関連で分けており、通常のPR作成・更新では
リリース関連のジョブはChecks一覧に出てきません。

- **CI**（[`.github/workflows/ci.yml`](.github/workflows/ci.yml)。`main`へのpush / 全PR）: `pnpm typecheck` / `pnpm lint` / `pnpm build` / `pnpm test` を実行（実体は [`.github/workflows/test.yml`](.github/workflows/test.yml) の再利用ワークフロー）
- **普段のリリース**（[`.github/workflows/auto-release.yml`](.github/workflows/auto-release.yml)）: `auto-release` ラベル付きのPRをオーナーがマージすると、本番デプロイ、動作確認、タグとGitHub Releaseの作成まで行う（[手順](docs/AUTO_RELEASE.md)）
- **緊急用の手動リリース**（[`.github/workflows/release.yml`](.github/workflows/release.yml)。Actionsタブから手動で "Run workflow" を実行）: 上記CIと同じチェックを再度実行した上で、`pnpm build` でブラウザ側バンドルを生成し、`wrangler deploy --minify` で本番デプロイ

`auto-release` ラベルのないPRは、マージしてもデプロイされません。
候補が承認待ちの間は、文書と `.claude/` 以外を変えるPRを先にマージしないでください。デモで試した内容とずれて、リリースが止まります（マージしたら、候補に `main` を取り込んでデモをやり直します）。

手動でリリースするときは、
`.github/workflows/release.yml` を選び、対象ブランチ（通常は`main`）を指定して手動で実行してください
（GitHubリポジトリの Actions タブ → Release → Run workflow）。

デプロイジョブを動かすには、以下のSecretsを `production` 環境に設定してください（Settings → Environments →
`production`）。リポジトリ全体のSecretsに置くと、どのブランチのワークフローからも読めてしまうため、環境だけに置きます。

| Secret | 説明 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Workersへのデプロイ権限を持つ[Cloudflare APIトークン](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) |
| `CLOUDFLARE_ACCOUNT_ID` | デプロイ先のCloudflareアカウントID |

`SESSION_SECRET` はこれらのSecretsとは別物です。CIの型生成・テストではダミー値（`.dev.vars`と同じ
`dev-only-secret-change-me`）をワークフロー内で使い捨て生成しており、本番のシークレットには影響しません。
本番用の`SESSION_SECRET`は上記の通り`wrangler secret put`で設定したままにしてください。

### デプロイに承認を必須にする（本リポジトリはpublicなので推奨）

デプロイジョブは `environment: production` を指定済みです。GitHubのEnvironment保護ルールで
承認者を必須にすると、候補PRのマージや手動の "Run workflow" の後も、実際の`wrangler deploy`実行は
指定した承認者の承認が下りるまで一時停止します。

1. リポジトリの **Settings → Environments → New environment** で `production` という名前の環境を作成（既にあれば選択）
2. **Deployment protection rules** の **Required reviewers** を有効化し、自分（または承認してほしいメンバー）を追加
3. 保存後は、マージまたは手動実行 → CI成功 → デプロイジョブが `Waiting` 状態になり、Actionsタブから承認するまでデプロイされない

### その他、publicリポジトリとして確認しておきたい設定

これらもGitHubの管理画面での設定が必要です（APIからは変更できません）。

- **Settings → Branches**: `main` にブランチ保護ルールを設定し、PR経由でのマージ・CIのパス必須化・force push禁止を有効化
- **Settings → Code security**: Secret scanning / Push protection、Dependabot alerts・Dependabot security updates を有効化（publicリポジトリではデフォルトで一部有効ですが、Push protectionは確認推奨）
- **Settings → Actions → General**: 「Fork pull request workflows」まわりの権限が必要以上に広くなっていないか確認（デフォルトのままで問題ありません）

## プロジェクト構成

```
src/
  index.ts                    # Honoアプリのエントリポイント・ルーティング
  session.ts                  # ユーザーセッション(署名付きCookie)
  locale.ts                   # 表示言語の判定・Cookieへの保存(Worker側)
  recent-rooms.ts             # 最近開いた部屋の履歴(Cookie)
  usage-stats.ts              # 日ごとの利用数（部屋の作成と公開の合計だけ）
  room-name.ts                # 部屋名の既定値の自動生成
  bindings.ts                 # Cloudflare Bindingsの型定義
  types.ts                    # 部屋の状態・WebSocketメッセージの型（ブラウザ側とも共有）
  i18n.ts                     # 日本語/英語の文言定義（ブラウザ側とも共有）
  views.tsx                   # サーバーサイドで返すHTML（hono/jsx の関数コンポーネント）
  durable-objects/
    poker-room.ts             # 部屋(プランニングセッション)を表すDurable Object
  client/                     # ブラウザ側（hono/jsx/dom の関数コンポーネント。Vite で dist/ にバンドル）
    app.tsx                   # ルーム画面のエントリ
    room.tsx                  # ルーム画面のコンポーネント
    use-room-socket.ts        # WebSocket 接続・再接続の hook
    qr-code.tsx               # 招待URLのQRコード
    corner-controls.tsx       # 右上の言語・テーマメニュー
    language-switch.ts        # 部屋の中での、開き直さない言語切り替え
    display-name.ts           # 言語切り替え後の表示名の決定
    locale.ts                 # <html lang> から表示言語を読み取る
    tsconfig.json             # ブラウザ用 tsconfig（DOM の型あり）
public/
  style.css                   # 静的ファイルのソース（vite build が dist/ にコピー）
  favicon.svg                 # アイコンの元の絵。変えたら favicon.ico と apple-touch-icon.png も作り直す
  favicon.ico                 # SVG に対応しないブラウザ用
  apple-touch-icon.png        # iPhone のホーム画面用
  link-preview.png            # リンクを貼ったときの画像。元の絵は docs/images/link-preview.svg
dist/                         # vite build の出力（git 管理外。Workers Static Assets の配信元）
vite.config.ts                # ブラウザ側バンドルの設定
docs/
  SESSION.md                  # セッション実装の解説（学習用）
  DESIGN.md                   # 見た目の方針と、色の使い分け
  AUTO_RELEASE.md             # 自動開発・承認・リリースの手順
  AUTO_RELEASE_CHECKLISTS.md  # 上記の各工程の品質チェックリスト
test/
  poker-room.test.ts
  session.test.ts
  views.test.ts
```

## ライセンス

MIT © [r0ku](LICENSE)
