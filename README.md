# turbowarp-extension-tools

English | [日本語](README.ja.md)

Development commands shared by TurboWarp extensions made from `turbowarp-extension-template`. They replace the copies of
`build-samples`, `verify-samples`, `generate-readme` and `prepare-pages` in each repository. The package has no runtime
dependencies and is not part of any extension.

## Commands

Run them in the repository of the extension.

| Command | What it does |
|---|---|
| `turbowarp-extension-tools samples build` | Builds `samples/*.sb3`, and `dist/*.startup-flags.js` if the sample has startup flags |
| `turbowarp-extension-tools samples check` | Fails if a committed sample differs from its sources |
| `turbowarp-extension-tools samples variant` | Builds only `dist/*.startup-flags.js` |
| `turbowarp-extension-tools readme build` | Writes the block reference between the markers |
| `turbowarp-extension-tools readme check` | Fails if the block reference is out of date |
| `turbowarp-extension-tools repo check` | Fails if `package.json`, the READMEs, `LICENSE` or the npm package breaks the rules of the family |
| `turbowarp-extension-tools pages` | Collects the GitHub Pages artifact in `_site/` |

The same input always gives the same SB3, byte for byte. The sample embeds the distributed file as is.

## Files it reads

- `samples/manifest.json`: the extension, its samples and the other extensions they use
- `samples/<name>/project.json` and its costumes and sounds
- `src/block-definitions.json`, `dist/` and the site (`docs/`)

## Settings

`extension-tools.json` is optional. An unknown name or value is an error.

| Setting | Default | Meaning |
|---|---|---|
| `samples.extensionOrder` | `"standard"` | Order of the other extensions in an SB3: `"standard"`, `"dependencies-first"` or `"self-first"`. It exists to keep committed samples unchanged |
| `readme.files` | `["README.md"]` | Files with the `BEGIN` / `END GENERATED BLOCKS` markers |
| `readme.hiddenBlocks` | `"show"` | Blocks hidden from the palette: `"show"`, `"label"` or `"omit"` |
| `readme.featureFlags` | `false` | Show the feature flag of a block |
| `readme.menus` | `false` | Show the menu of an argument |
| `readme.collapse` | `false` | Fold the table of each block |
| `pages.source` | `"docs"` | Folder of the site |
| `pages.include` | `[]` | More files or folders for the site: a path, or `{"from": "schemas", "to": "schema"}` |

## Repository check

`repo check` reads `repo-policy.json` and reports all problems at once. It needs the built `dist/`.

| Key | Meaning |
|---|---|
| `schemaVersion` | `1` |
| `productName` | The H1 of both READMEs |
| `canonicalReadme`, `localizedReadmes.ja` | The English and the Japanese README |
| `author`, `repository` | The author object and the GitHub `owner/name` that `package.json` must match |
| `licensePolicy` | `"mpl-2.0"` |
| `packageManager` | `"pnpm"`, or `"pnpm@12.31.0"` to hold `package.json` to one version |
| `node` | `{"minimum": "24"}`. Add `"range": "^22.18.0 \|\| >=24"` if the package also supports Node.js 22 |
| `requiredFiles` | Files that `package.json` lists and the npm package carries |
| `migrationChecklist` | Notes for maintainers; must not be empty |
| `readme` | Optional. Where the English README differs from the standard, see below |
| `blockIcon`, `sharedSiteHeader` | Optional, both or neither. They add the checks of the README opening, the block icon and the site header |

The English README needs the sections `What it does`, `Requirements and safety` and `Block reference`, the generated
block markers, an example with the current version, and the path of the bundle. Declare only what differs:

```json
"readme": {
  "headings": {"Requirements and safety": "Before you start", "Block reference": false},
  "generatedBlocks": false,
  "pinnedExample": false,
  "bundle": false
}
```

A text in `headings` is the heading used instead; `false` means that the README has no such section. The other keys
only take `false`. The check also fails if a declared difference no longer exists.

An extension with `extension-build.json` is also checked against the standard build profile. That needs
`@kubohiroya/turbowarp-extension-manifest` in the repository.

Keep the checks that only one extension needs in that repository, and run them after this command.

## Functions

`@kubohiroya/turbowarp-extension-tools` also exports `buildSamples(root, {check})`, `buildReadme(root, {check})`,
`preparePages(root)`, `checkRepository(root)` and the startup-flag helpers, for checks that only one extension needs.

## Development

```sh
pnpm install
pnpm run check
```

## License

[MPL-2.0](LICENSE)
