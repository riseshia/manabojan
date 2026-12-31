# 学ぼうじゃん

打ちながら学ぶための、一人用のリーチ麻雀。ブラウザーでCPU 3人と対局し、見たいときに「解説」を開くと、いまの場面で何を切る（鳴く）のがおすすめか、なぜほかの牌ではないのかを読める。

- 東風戦と、東1局だけの一局戦。ルールは天鳳の段位戦に合わせる
- 解説は、その時点で自分に見えている情報だけから計算する。相手の手牌や山は使わない
- 局が終わると、点数の計算を符から順に見られ、自分の打牌を一つずつ振り返れる。終わった対局は、新しい順に10件までブラウザーに残る
- 日本語と韓国語。牌の名前と麻雀用語には読みを付けられる
- PCとスマホのブラウザーだけで動き、サーバーはない

## 動かす

Node.js 26以上とnpmが要る。画面の表示にはWebGL2を使う。

```sh
cd app
npm ci
npm run dev        # http://127.0.0.1:5173
```

| `app/`のコマンド | すること |
|---|---|
| `npm test` | テスト |
| `npm run typecheck` | 型検査 |
| `npm run build` | `app/dist/`に静的ファイルを作る |

`npm run dev`の間だけ、次のページを開ける。公開するビルドには入らない。

- `/scene.html`：対局の画面を、決まった場面で開く。用意した場面を選ぶか、対局中にCキーで写したJSONを貼る。`/scene.html?scene=turn&lang=ko&answer=1&basis=1`のように、言語と、解説や根拠を開いておくかも指定できる。続きは打てない
- `/table-demo.html`：卓の表示だけを確かめる

場面をまとめて画像にするには、サーバーを動かしたまま次を実行する。JSONを保存したファイルも、場面の名前の代わりに渡せる。`playwright-core`は依存に入れていないので、別に用意する。入れた場所とブラウザーは、`PLAYWRIGHT`と`CHROMIUM`で指定できる。

```sh
node scripts/shoot.mjs --answer --lang ja,ko --size 1280x720,402x714 --out dist/shots turn call replay
```

GitHub Pagesへは、GitHub Actionsの「Deploy to GitHub Pages」を手で実行したときだけ配布する。

## 構成

| 場所 | 中身 |
|---|---|
| `app/` | ゲームの画面、推奨の計算、解説の文章 |
| `core/` | ルールエンジン。1局の進行、シャンテン、役と点数、検査に使う単純なCPU。外に見せる型は`core/contract.ts` |
| `core/harness/` | ルールエンジンが決まりどおりに動くかの検査 |
| `selfplay/` | CPU同士の対局で牌譜を作り、測る道具。使い方は`selfplay/README.md` |
| `forecast/` | アガリや放銃を予測するモデル。まだゲームにはつないでいない。詳しくは`forecast/README.md` |
| `docs/` | 仕様 |

`app/src/`の中は次のとおり。

| 場所 | 役割 |
|---|---|
| `app/` | 対局の進行、解説カード、精算、振り返り |
| `advisor/` | 候補ごとの事実と評価を計算し、推奨と理由のデータを作る。Web Workerで動く |
| `explain/` | 理由のデータを日本語と韓国語の文にする。用語と役の名前の表もここにある |
| `cpu/` | 対局相手の打ち方と名前。推奨の計算は使わない |
| `match/` | 局をつないで対局にする。連荘、南入、終了の判定 |
| `history/` | 終わった対局の保存と再現、履歴の画面 |
| `table/`、`table3d/` | 卓に渡すデータの形と、3Dの描画 |
| `lobby/`、`ui/`、`i18n/`、`audio/` | タイトル、共通の部品と色、画面の文、音 |
| `dev/` | 開発用の場面のページ |

`core`が作る「自分に見える情報」（`PlayerView`）だけを`advisor`とCPUが受け取り、`advisor`の結果を`explain`が文にする。画面はそれを表示するだけで、判断をしない。

## ルールエンジンと対局の検査

```sh
cd core
npm ci
npm test
npm run typecheck
node harness/run.ts --quick    # --quickを外すと全件
```

`selfplay/`と`forecast/`は追加のインストールなしで`npm test`を実行できる。`npm run typecheck`は`core/`に入れたTypeScriptを使うので、先に`core/`で`npm ci`をする。

## 文書

| 文書 | 読むとき |
|---|---|
| [docs/brief.md](docs/brief.md) | 何を作るか、何が決まっているかを知りたい。食い違うときはこれに従う |
| [docs/core-contract.md](docs/core-contract.md) | 採用しているルール、`core/`の値の意味、検査の基準 |
| [docs/ui-style.md](docs/ui-style.md) | 色、文字、部品、PCの配置、解説カードと精算の見せ方 |
| [docs/mobile.md](docs/mobile.md) | スマホの配置と、PC・スマホの操作 |
| [docs/japanese-style.md](docs/japanese-style.md) | 日本語の用語、牌の読み、文の書き方 |
| [docs/korean-style.md](docs/korean-style.md) | 韓国語の用語、読み、文の書き方 |

文書、コードのコメント、テスト名は日本語で書く。

## 素材

- 牌の画像：[FluffyStuff/riichi-mahjong-tiles](https://github.com/FluffyStuff/riichi-mahjong-tiles)（CC0）
- 打牌の音：[Freesound 785585](https://freesound.org/people/Detective_Lemons/sounds/785585/)（CC0）を[tsukikage-mahjong](https://github.com/hiroshi-manabe/tsukikage-mahjong)（MIT）が編集したもの
- 声：VOICEVOX:ずんだもん
- 題字の書体：[Zen Kaku Gothic New](https://github.com/googlefonts/zen-kakugothic)（SIL OFL 1.1）。文字をパスにして使い、フォントは含まない

出どころと条件の原文は`app/public/tiles/`と`app/public/audio/`にある。

## ライセンス

コードと文書は[MIT](LICENSE)。素材、ゲームに入っているライブラリ、`forecast/weights.ts`はそれぞれの条件に従う。一覧と全文は[THIRD_PARTY_LICENSES.txt](app/public/THIRD_PARTY_LICENSES.txt)にあり、公開したゲームと一緒に配る。
