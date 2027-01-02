# turbowarp-extension-tools

[English](README.md) | 日本語

`turbowarp-extension-template` から作った TurboWarp 拡張で使う、共通の開発用コマンドです。各リポジトリにコピーされている
`build-samples`、`verify-samples`、`generate-readme`、`prepare-pages` の代わりに使います。実行時の依存パッケージはなく、
拡張の配布物にも入りません。

## コマンド

拡張のリポジトリで実行します。

| コマンド | 内容 |
|---|---|
| `turbowarp-extension-tools samples build` | `samples/*.sb3` を作る。起動設定があれば `dist/*.startup-flags.js` も作る |
| `turbowarp-extension-tools samples check` | コミット済みのサンプルが元データと違えば失敗する |
| `turbowarp-extension-tools samples variant` | `dist/*.startup-flags.js` だけを作る |
| `turbowarp-extension-tools readme build` | 目印の間にブロックの説明を書く |
| `turbowarp-extension-tools readme check` | ブロックの説明が古ければ失敗する |
| `turbowarp-extension-tools repo check` | `package.json`、README、`LICENSE`、npm に含めるファイルがファミリーの決まりに合わなければ失敗する |
| `turbowarp-extension-tools pages` | GitHub Pages に置くファイルを `_site/` に集める |

同じ入力からは、いつもバイト単位で同じ SB3 ができます。サンプルには、配布するファイルをそのまま埋め込みます。

## 読むファイル

- `samples/manifest.json`: 拡張、サンプル、サンプルが使うほかの拡張
- `samples/<名前>/project.json` と、そのコスチュームと音
- `src/block-definitions.json`、`dist/`、サイト（`docs/`）

## 設定

`extension-tools.json` は省略できます。知らない名前や値はエラーになります。

| 設定 | 既定値 | 意味 |
|---|---|---|
| `samples.extensionOrder` | `"standard"` | SB3 に書くほかの拡張の順番。`"standard"`、`"dependencies-first"`、`"self-first"`。コミット済みのサンプルを変えないための設定 |
| `readme.files` | `["README.md"]` | `BEGIN` / `END GENERATED BLOCKS` の目印があるファイル |
| `readme.hiddenBlocks` | `"show"` | パレットに出さないブロックの扱い。`"show"`（載せる）、`"label"`（印を付ける）、`"omit"`（載せない） |
| `readme.featureFlags` | `false` | ブロックの機能フラグを載せる |
| `readme.menus` | `false` | 引数のメニュー名を載せる |
| `readme.collapse` | `false` | ブロックごとの表を折りたたむ |
| `pages.source` | `"docs"` | サイトのフォルダー |
| `pages.include` | `[]` | サイトに加えるファイルやフォルダー。パス、または `{"from": "schemas", "to": "schema"}` |

## リポジトリの検査

`repo check` は `repo-policy.json` を読み、見つかった問題をまとめて報告します。先に `dist/` のビルドが必要です。

| 項目 | 意味 |
|---|---|
| `schemaVersion` | `1` |
| `productName` | 両方の README の H1 |
| `canonicalReadme`、`localizedReadmes.ja` | 英語と日本語の README |
| `author`、`repository` | `package.json` と一致させる作者と、GitHub の `所有者/名前` |
| `licensePolicy` | `"mpl-2.0"` |
| `packageManager` | `"pnpm"`。`package.json` を1つの版に揃えるなら `"pnpm@12.31.0"` |
| `node` | `{"minimum": "24"}`。Node.js 22 にも対応するなら `"range": "^22.18.0 \|\| >=24"` を足す |
| `requiredFiles` | `package.json` に書き、npm パッケージに含めるファイル |
| `migrationChecklist` | 保守する人へのメモ。空にはできない |
| `readme` | 省略できる。英語の README が標準と違う箇所（下記） |
| `blockIcon`、`sharedSiteHeader` | 省略できる。書くなら両方。README の冒頭、ブロックアイコン、サイトの共通ヘッダーの検査が加わる |

英語の README には、`What it does`・`Requirements and safety`・`Block reference` の見出し、生成したブロック一覧の目印、
今の版を書いた例、配布ファイルのパスが必要です。違う箇所だけを書きます。

```json
"readme": {
  "headings": {"Requirements and safety": "Before you start", "Block reference": false},
  "generatedBlocks": false,
  "pinnedExample": false,
  "bundle": false
}
```

`headings` の文字列は代わりに使う見出しで、`false` はその節がないことを表します。ほかの項目に書けるのは `false` だけです。
書いた違いが実際にはなくなったときも、検査は失敗します。

`extension-build.json` がある拡張では、標準のビルド設定に合うかも検査します。そのリポジトリに
`@kubohiroya/turbowarp-extension-manifest` が必要です。

1つの拡張だけに必要な検査は、そのリポジトリに残し、このコマンドに続けて実行します。

## 関数

`@kubohiroya/turbowarp-extension-tools` から、`buildSamples(root, {check})`、`buildReadme(root, {check})`、
`preparePages(root)`、`checkRepository(root)` と、起動設定の補助関数も使えます。1つの拡張だけに必要な検査を書くときに使います。

## 開発

```sh
pnpm install
pnpm run check
```

## ライセンス

[MPL-2.0](LICENSE)
