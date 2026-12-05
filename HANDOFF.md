# WhichLive 引き継ぎ資料

> このファイルは GitHub Pages で公開されます（https://whichlive.github.io/HANDOFF.md）。秘密情報は書かないこと。

## 1. 概要

2択の選択肢を選ばせ、「その選択肢を選んだ人がどれくらいいるか」を表示する、Web ベースの短いノベルゲーム。
アカウント不要で誰でも投票でき、集計はリアルタイムに更新される。

| 項目 | 値 |
|---|---|
| 公開 URL | https://whichlive.github.io/ |
| リポジトリ | `whichlive/whichlive.github.io`（GitHub 組織 `whichlive`、公開）。旧 `testamentsf-web/WhichLive` から移管・改名済み |
| ホスティング | GitHub Pages（`main` ブランチ / ルート、ビルドなし） |
| 集計バックエンド | Firebase（プロジェクト ID `whichlive-42c8c`、Spark 無料プラン） |
| 現状 | 土台が完成し、投票と集計が動作する（オーナー確認済み）。物語・絵は**仮のサンプル** |

## 2. ファイル構成

| ファイル | 役割 |
|---|---|
| `index.html` | ページのすべて（HTML / CSS / JS を 1 ファイルに収録）。ビルド不要 |
| `firestore.rules` | Firestore セキュリティルールの**控え**。自動では反映されない（4 章参照） |
| `HANDOFF.md` | この資料 |

## 3. 仕組み

- Firebase JS SDK **11.10.0** を `https://www.gstatic.com/firebasejs/11.10.0/` から動的 `import()` で読み込む（npm なし）。
- 訪問者は **匿名認証（signInAnonymously）** で自動ログインし、ブラウザごとの uid で 1 票を管理する。
- Firestore（データベース `(default)`、ロケーション `asia-northeast1`、Standard エディション、本番環境モード）
- Firebase 設定値（`FB_CFG`）は `index.html` に直書きしてある。Web 用 config は公開前提の値なので問題ない。

### データモデル

| パス | 内容 | 読み | 書き |
|---|---|---|---|
| `votes/{uid}` | `{ c: { [sceneId]: optionId }, t: serverTimestamp }` 各ユーザーの選択 | 本人のみ | 本人のみ。場面キーの**追加だけ**可（変更・削除は不可） |
| `tally/{sceneId}` | `{ [optionId]: number }` 場面ごとの票数 | 誰でも | 下記の条件を満たすときだけ |

投票時は **1 回の batch** で次の 2 つを書く。
1. `votes/{uid}` に `{c:{[sid]:oid}}` を merge する
2. `tally/{sid}` の `oid` を `increment(1)` する

ルール（`validTally`）で次を検証する。
- 同じ batch で `votes/{uid}` にその場面の選択が**初めて**追加されている（`getAfter` / `get` で確認）
- 変更されたフィールドがその選択肢だけで、値がちょうど +1 である
- ID の形式：場面 `^s[0-9]{1,3}$`、選択肢 `^[a-z]$`

これにより、二重投票・数値の直接改ざん・投票の変更や削除はすべて拒否される。

### 画面側の処理（`index.html` の `<script type="module">`）

- `SC`：物語データの配列。`{id, art, text, q, opts:[{id, label, next}]}`。`next` は分岐先の場面 ID で、`null` なら結末。
  - 2026-12-05：テスト用の物語「ちえりは犬派？猫派？」（場面 `s10`〜`s14`、a=犬・b=猫）に差し替えた。旧サンプル `s1`〜`s3` のテスト票と混ざらないよう、場面 ID を `s10` から始めている。
- `END`：結末の画面の絵（`ART` のキー）と文。
- 語り手：場面・`END` の `who` に画像名を書くと、`img/chieri/<who>.webp` を舞台の左に出す（`setWho`）。画像は VTuberパロディゲームのスプライトから `tools/make_chieri.py` で合成した（ポーズ＋表情、胸から上）。絵は語り手の分だけ右へ寄せ（`R()`）、狭い画面では右寄せで切り取る（`xMaxYMid slice`）。
- `ART`：一枚絵（SVG、viewBox 800×450）を返す関数の辞書。`fork` / `stall` / `star`（旧サンプル）、`dogcat` / `town` / `chart` / `history` / `quiz` がある。犬・猫のシルエットは `dog()` / `cat()`。
- `COL`：選択肢の色。現状は `a`（琥珀 `--a`）と `b`（青緑 `--b`）だけ定義している。3 択以上にする場合は追加が必要。
- 起動時：`tally` コレクションを `onSnapshot` で購読し、自分の `votes/{uid}` を読んで既投票の場面を復元する。
- 状態表示：`loading`（10 秒で `slow`）→ `live` / `err`。投票の書き込みに失敗したら「通信エラー」と表示する。
- 参加人数は、最初の場面（`SC[0]`）の総票数で表示している。
- キーボード：`1` / `2` で選択、Enter で次へ。

## 4. 運用上の注意（重要）

- **ルールの反映は手動**。`firestore.rules` を変更したら、Firebase コンソール →「Firestore Database」→「ルール」に貼り付けて「公開」する必要がある（CLI デプロイの仕組みはない）。
- **場面・選択肢の ID を変えたり使い回したりすると、古い票と混ざる**。本番の物語に差し替えるときは、コンソールの「データ」から `tally` と `votes` を削除してリセットする（現在はテスト票が入っている）。
- Firestore を「テストモード」にしないこと。サービスアカウントの鍵をリポジトリに置かないこと。
- 1 票の単位は「ブラウザ」。ブラウザを変えたりデータを消したりすれば、同じ人が再投票できる（アカウント不要の仕様上、許容している）。
- 無料枠：書き込み 2 万件/日、読み込み 5 万件/日。

### 開発環境の制約（Claude Code クラウドセッション）

- コンテナから `*.github.io` への接続はプロキシで遮断されている。また、Firebase への実接続テストは自動モードで拒否された。そのため、**公開ページでの動作確認はオーナーに依頼する**。
- プッシュするには、GitHub 組織 `whichlive` のこのリポジトリに **Claude GitHub App** がインストールされている必要がある（現在インストール済み）。
- 構文チェックは、`<script type="module">` の中身を `.mjs` に切り出して `node --check` で行える。

## 5. これまでの経緯

1. 最初は claude.ai のアーティファクト（共有 DB）で試作した。しかし、公開リンクで来た組織外の人は閲覧専用で投票できないため、GitHub Pages ＋ Firebase に移行した。
2. 最初のルールでは `Set.toList()` を使っていた。Firestore のルール言語では使えないため、全投票が拒否されていた。`affectedKeys().hasOnly([opt])` 方式に修正して解決した。

## 6. 今後の TODO（オーナーと相談して決める）

- [ ] 本番の物語：場面数、本文、選択肢、分岐構造
- [ ] 絵柄：現在の夜の街の SVG を続けるか、変えるか（場面ごとに `ART` を追加する）
- [ ] タイトル（現在は「あなたはどっち？」）と `<title>`
- [ ] SNS 共有用の OGP（`og:title` / `og:description` / `og:image`。画像は絶対 URL で指定）、favicon
- [ ] 本番公開前に `tally` / `votes` をリセットする
- [ ] 必要になったら：Firebase App Check（ボット対策）、3 択以上への対応（`COL` とルールはそのままで動く）
