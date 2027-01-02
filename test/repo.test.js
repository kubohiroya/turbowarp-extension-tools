import assert from 'node:assert/strict';
import {rm} from 'node:fs/promises';
import {test} from 'node:test';
import {checkRepository} from '../src/index.js';
import {fixture} from './fixture.js';

const AUTHOR = {name: 'Ada', url: 'https://example.com/ada'};
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>';
const HEADER = 'https://example.com/header.js';
const ICON_URI = `data:image/svg+xml;base64,${Buffer.from(ICON).toString('base64')}`;
const LICENSE = `Mozilla Public License Version 2.0
==================================

Exhibit A - Source Code Form License Notice
`;
const README = `# Demo

<img src="assets/block-icon.svg" alt="">

English | [日本語](README.ja.md)

Blocks that say things.

## What it does
## Requirements and safety
## Block reference

<!-- BEGIN GENERATED BLOCKS -->
<!-- END GENERATED BLOCKS -->

Load dist/demo.js from @example/demo@1.0.0.

## License

MPL-2.0
`;
const README_JA = `# Demo

<img src="assets/block-icon.svg" alt="">

[English](README.md) | 日本語

ことばを話すブロックです。
`;

/** An extension that follows the rules. @param {import('node:test').TestContext} t */
async function repository(t) {
  const repo = await fixture(t);
  await repo.write('package.json', {
    name: '@example/demo', version: '1.0.0', description: 'Demo', author: AUTHOR, license: 'MPL-2.0',
    homepage: 'https://example.com/', packageManager: 'pnpm@12.0.0', engines: {node: '>=24'},
    repository: {type: 'git', url: 'git+https://github.com/example/demo.git'},
    bugs: {url: 'https://github.com/example/demo/issues'},
    files: ['dist/', 'README.md', 'README.ja.md', 'LICENSE'],
    scripts: {check: 'pnpm run test'}
  });
  await repo.write('repo-policy.json', {
    schemaVersion: 1, productName: 'Demo', author: AUTHOR, repository: 'example/demo', licensePolicy: 'mpl-2.0',
    canonicalReadme: 'README.md', localizedReadmes: {ja: 'README.ja.md'}, node: {minimum: '24'},
    packageManager: 'pnpm', requiredFiles: ['README.md', 'README.ja.md', 'LICENSE'], migrationChecklist: ['Run check.']
  });
  await repo.write('README.md', README);
  await repo.write('README.ja.md', README_JA);
  await repo.write('LICENSE', LICENSE);
  await repo.write('pnpm-lock.yaml', '');
  await repo.write('src/config.ts', "export const extensionConfig = {\n  slug: 'demo',\n  license: 'MPL-2.0'\n} as const;\n");
  return repo;
}

/** The same extension with the icon and the shared header. @param {import('node:test').TestContext} t */
async function familyRepository(t) {
  const repo = await repository(t);
  await repo.edit('repo-policy.json', policy => Object.assign(policy, {blockIcon: 'assets/block-icon.svg', sharedSiteHeader: HEADER}));
  await repo.edit('package.json', metadata => metadata.files.push('assets/'));
  await repo.write('assets/block-icon.svg', `${ICON}\n`);
  await repo.write('docs/index.html', `<style>:root{color-scheme:light dark}</style><script src="${HEADER}"></script>`);
  await rm(repo.file('src/config.ts'));
  await repo.write('src/extension-config.json', {
    id: 'demo', slug: 'demo', license: 'MPL-2.0', unsandboxed: true, blockIconURI: ICON_URI
  });
  return repo;
}

/** @param {string} root */
async function problems(root) {
  try {
    await checkRepository(root);
    return [];
  } catch (error) {
    return /** @type {Error} */ (error).message.split('\n- ').slice(1);
  }
}

/** @typedef {Awaited<ReturnType<typeof repository>>} Repo */
/** @param {string} file @param {string} from @param {string} to */
const text = (file, from, to) => async (/** @type {Repo} */ repo) => {
  const before = await repo.read(file);
  assert.ok(before.includes(from), `${file} holds ${from}`);
  await repo.write(file, before.replace(from, to));
};
/** @param {(value: any) => void} change */
const metadata = change => (/** @type {Repo} */ repo) => repo.edit('package.json', change);
/** @param {(value: any) => void} change */
const policy = change => (/** @type {Repo} */ repo) => repo.edit('repo-policy.json', change);

/** @type {[RegExp, (repo: Repo) => Promise<unknown>][]} */
const BROKEN = [
  [/schemaVersion/u, policy(value => { value.schemaVersion = 2; })],
  [/productName must name/u, policy(value => { value.productName = ' '; })],
  [/author\.name/u, policy(value => { value.author.name = ''; })],
  [/must be the GitHub owner\/name/u, policy(value => { value.repository = 'demo'; })],
  [/licensePolicy/u, policy(value => { value.licensePolicy = 'mit'; })],
  [/packageManager must be pnpm/u, policy(value => { value.packageManager = 'npm'; })],
  [/node\.minimum/u, policy(value => { value.node.minimum = '20'; })],
  [/node\.range/u, policy(value => { value.node.range = '*'; })],
  [/requiredFiles must list/u, policy(value => { value.requiredFiles = []; })],
  [/migration checklist/u, policy(value => { value.migrationChecklist = []; })],
  [/author must match/u, metadata(value => { value.author.name = 'Bob'; })],
  [/description must be/u, metadata(value => { value.description = ' '; })],
  [/homepage must be/u, metadata(value => { delete value.homepage; })],
  [/license must be MPL/u, metadata(value => { value.license = 'MIT'; })],
  [/pin pnpm/u, metadata(value => { value.packageManager = 'npm@11.0.0'; })],
  [/engines\.node must be >=24/u, metadata(value => { value.engines.node = '>=20'; })],
  [/repository\.url/u, metadata(value => { value.repository.url = 'git+https://github.com/example/other.git'; })],
  [/bugs\.url/u, metadata(value => { value.bugs.url = 'https://github.com/example/other/issues'; })],
  [/files must include dist\//u, metadata(value => { value.files[0] = 'dist/demo.js'; })],
  [/files must include README\.ja\.md/u, metadata(value => { value.files = value.files.filter((/** @type {string} */ file) => file !== 'README.ja.md'); })],
  [/check must use pnpm run/u, metadata(value => { value.scripts.check = 'npm run test'; })],
  [/README\.md H1/u, text('README.md', '# Demo', '# Other')],
  [/link to README\.ja\.md/u, text('README.md', '[日本語](README.ja.md)', '日本語')],
  [/What it does/u, text('README.md', '## What it does', '## Features')],
  [/Requirements and safety/u, text('README.md', '## Requirements and safety', '## Requirements')],
  [/Block reference/u, text('README.md', '## Block reference', '## Blocks')],
  [/headings may only name/u, policy(value => { value.readme = {headings: {License: 'Terms'}}; })],
  [/readme\.license is not valid/u, policy(value => { value.readme = {license: false}; })],
  [/readme\.bundle is not valid/u, policy(value => { value.readme = {bundle: true}; })],
  [/replaces Block reference, but/u, policy(value => { value.readme = {headings: {'Block reference': false}}; })],
  [/heading Blocks, which/u, policy(value => { value.readme = {headings: {'Block reference': 'Blocks'}}; })],
  [/has a generated block start marker/u, policy(value => { value.readme = {generatedBlocks: false}; })],
  [/has a generated block end marker/u, policy(value => { value.readme = {generatedBlocks: false}; })],
  [/has a package example/u, policy(value => { value.readme = {pinnedExample: false}; })],
  [/README\.md has dist\/demo\.js/u, policy(value => { value.readme = {bundle: false}; })],
  [/start marker/u, text('README.md', '<!-- BEGIN GENERATED BLOCKS -->', '')],
  [/end marker/u, text('README.md', 'GENERATED BLOCKS -->\n\n', 'GENERATED BLOCKS -->\n<!-- END GENERATED BLOCKS -->\n')],
  [/version-pinned/u, text('README.md', 'demo@1.0.0', 'demo')],
  [/License section/u, text('README.md', 'MPL-2.0', 'MIT')],
  [/must document dist\/demo\.js/u, text('README.md', 'dist/demo.js', 'the file')],
  [/mirror the product H1/u, text('README.ja.md', '# Demo', '# デモ')],
  [/full text/u, text('LICENSE', '====', '')],
  [/Exhibit A/u, text('LICENSE', 'Exhibit A', 'Exhibit')],
  [/config\.ts must expose/u, text('src/config.ts', 'MPL-2.0', 'MIT')],
  [/generated extension bundle/u, repo => rm(repo.file('dist/demo.js'))]
];

/** @type {[RegExp, (repo: Repo) => Promise<unknown>][]} */
const BROKEN_FAMILY = [
  [/both blockIcon and sharedSiteHeader/u, policy(value => { delete value.blockIcon; })],
  [/README\.md must open with the language switcher/u, text('README.md', 'English | ', '')],
  [/README\.ja\.md must open with the language switcher/u, text('README.ja.md', ' | 日本語', '')],
  [/README\.md must show assets/u, text('README.md', '<img', '<object')],
  [/README\.ja\.md must open with one paragraph/u, text('README.ja.md', 'ことば', '- ことば')],
  [/must carry assets/u, metadata(value => { value.files.pop(); })],
  [/plain SVG/u, text('assets/block-icon.svg', '<svg', '<?xml?><svg')],
  [/viewBox/u, text('assets/block-icon.svg', 'viewBox', 'box')],
  [/no script/u, text('assets/block-icon.svg', '/>', '><script/></svg>')],
  [/same drawing/u, text('assets/block-icon.svg', '0 0 1 1', '0 0 2 2')],
  [/self-contained/u, repo => repo.edit('src/extension-config.json', value => { value.blockIconURI = 'icon.svg'; })],
  [/shared family header/u, text('docs/index.html', HEADER, 'other.js')],
  [/color-scheme/u, text('docs/index.html', 'light dark', 'light')]
];

for (const [name, create, cases] of /** @type {const} */ ([
  ['repository', repository, BROKEN], ['family page', familyRepository, BROKEN_FAMILY]
])) {
  test(`${name}: a repository that follows the rules passes`, async t => {
    assert.deepEqual(await problems((await create(t)).root), []);
  });
  test(`${name}: each rule is enforced`, {concurrency: 4}, async t => {
    await Promise.all(cases.map(([expected, breakIt]) => t.test(expected.source, async st => {
      const repo = await create(st);
      await breakIt(repo);
      const found = await problems(repo.root);
      assert.ok(found.some(message => expected.test(message)), `Expected ${expected} in ${JSON.stringify(found)}`);
    })));
  });
}

test('a README may be organized differently if the policy says so', async t => {
  const repo = await repository(t);
  await repo.write('README.md', '# Demo\n\n[日本語](README.ja.md)\n\n## Purpose\n## Blocks\n\nMPL-2.0\n');
  assert.equal((await problems(repo.root)).length, 7);
  await repo.edit('repo-policy.json', value => {
    value.readme = {
      headings: {'What it does': 'Purpose', 'Requirements and safety': false, 'Block reference': 'Blocks'},
      generatedBlocks: false, pinnedExample: false, bundle: false
    };
  });
  assert.deepEqual(await problems(repo.root), []);
  await text('README.md', '## Blocks', '## Blocks and menus')(repo);
  assert.match((await problems(repo.root)).join(), /heading Blocks, which/u);
  await text('README.md', 'MPL-2.0', 'MPL-2.0, @example/demo@0.9.0')(repo);
  assert.match((await problems(repo.root)).join(), /has a package example/u);
});

test('a linked stylesheet may declare the color scheme', async t => {
  const repo = await familyRepository(t);
  const link = '<link rel="stylesheet" href="./assets/site.css?v=1">';
  const page = (/** @type {string} */ head) => repo.write('docs/index.html', `${head}<script src="${HEADER}"></script>`);
  await page(link);
  assert.match((await problems(repo.root)).join(), /color-scheme/u);
  await repo.write('docs/assets/site.css', ':root{color-scheme:light dark}');
  assert.deepEqual(await problems(repo.root), []);
  for (const other of [`<!-- ${link} -->`, link.replace('stylesheet', 'preload'), link.replace('./', 'https://example.com/')]) {
    await page(other);
    assert.match((await problems(repo.root)).join(), /color-scheme/u);
  }
  await page(link);
  await repo.write('docs/assets/site.css', '/* :root{color-scheme:light dark} */');
  assert.match((await problems(repo.root)).join(), /color-scheme/u);
});

test('the declared Node.js range may include Node.js 22', async t => {
  const repo = await repository(t);
  const range = '^22.18.0 || >=24';
  await repo.edit('package.json', value => { value.engines.node = range; });
  assert.match((await problems(repo.root)).join(), /engines\.node must be >=24/u);
  await repo.edit('repo-policy.json', value => { value.node.range = range; });
  assert.deepEqual(await problems(repo.root), []);
});

test('the policy names both READMEs', async t => {
  const repo = await repository(t);
  await repo.edit('repo-policy.json', value => { delete value.localizedReadmes.ja; });
  await assert.rejects(checkRepository(repo.root), /must name canonicalReadme and localizedReadmes\.ja/u);
});

test('the policy may pin the exact pnpm version', async t => {
  const repo = await repository(t);
  await repo.edit('repo-policy.json', value => { value.packageManager = 'pnpm@12.0.0'; });
  assert.deepEqual(await problems(repo.root), []);
  await repo.edit('repo-policy.json', value => { value.packageManager = 'pnpm@12.0.1'; });
  assert.match((await problems(repo.root)).join(), /packageManager must be pnpm@12\.0\.1/u);
});

test('the command reports every problem and fails', async t => {
  const repo = await repository(t);
  assert.equal(repo.run('repo', 'check').status, 0);
  await repo.edit('package.json', value => { value.license = 'MIT'; value.engines.node = '>=20'; });
  const {status, stderr} = repo.run('repo', 'check');
  assert.equal(status, 1);
  assert.match(stderr, /license must be MPL-2\.0\n- .*engines\.node/u);
});

test('extension-build.json adds the checks of the standard build', async t => {
  const repo = await familyRepository(t);
  const files = [
    'dist/extension-development.json', 'dist/extension-manifest.json', 'dist/extension-package.json',
    'lib-module/extension-config.json', 'vite.config.ts', 'tsconfig.json', 'tsconfig.module.json', 'pnpm-workspace.yaml'
  ];
  for (const file of files) await repo.write(file, '{}');
  await repo.write('src/index.ts', '');
  await repo.write('extension-build.json', {
    entry: 'src/index.ts', settings: 'src/extension-config.json', blocks: 'src/block-definitions.json', lockfile: 'pnpm-lock.yaml'
  });
  await repo.edit('package.json', value => value.files.push(...files, 'extension-build.json', 'src/'));
  await assert.rejects(checkRepository(repo.root), /extension-manifest/u);

  // Stands in for the installed package: what it accepts is its own business.
  const manifest = 'node_modules/@kubohiroya/turbowarp-extension-manifest';
  await repo.write(`${manifest}/package.json`, {type: 'module', exports: {'./build-profile': './build-profile.js'}});
  await repo.write(`${manifest}/build-profile.js`, [
    'export const parseExtensionBuildProfile = value => value;',
    "export const parseExtensionBuildSettings = value => { if (!value.id) throw new Error('Invalid extension setting: id'); };"
  ].join('\n'));
  assert.deepEqual(await problems(repo.root), []);

  const profile = await repo.read('extension-build.json');
  await rm(repo.file('extension-build.json'));
  await assert.rejects(checkRepository(repo.root), /ENOENT.*extension-build\.json/u);
  await repo.write('extension-build.json', profile);

  await repo.edit('samples/manifest.json', value => { value.extension.unsandboxed = false; });
  assert.match((await problems(repo.root)).join(), /samples\/manifest\.json extension must be demo/u);
  await rm(repo.file('tsconfig.json'));
  assert.match((await problems(repo.root)).join(), /npm pack must include tsconfig\.json/u);
  await rm(repo.file('src/index.ts'));
  await assert.rejects(checkRepository(repo.root), /ENOENT.*index\.ts/u);
  await repo.edit('src/extension-config.json', value => { delete value.id; });
  await assert.rejects(checkRepository(repo.root), /Invalid extension setting: id/u);
});
