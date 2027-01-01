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

## Functions

`@kubohiroya/turbowarp-extension-tools` also exports `buildSamples(root, {check})`, `buildReadme(root, {check})`,
`preparePages(root)` and the startup-flag helpers, for checks that only one extension needs.

## Development

```sh
pnpm install
pnpm run check
```

## License

[MPL-2.0](LICENSE)
