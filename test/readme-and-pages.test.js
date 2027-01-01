import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {test} from 'node:test';
import {fixture} from './fixture.js';

const SETTINGS = 'extension-tools.json';

test('the block reference is written between the markers, and checked', async t => {
  const {read, run, write} = await fixture(t);
  const before = await read('README.md');
  const stale = run('readme', 'check');
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /out of date: README.md/);
  assert.equal(await read('README.md'), before);
  assert.equal(run('readme', 'build').status, 0);
  assert.equal(run('readme', 'check').status, 0);
  const readme = await read('README.md');
  assert.ok(readme.startsWith('# Demo\n\n<!-- BEGIN GENERATED BLOCKS -->\n\n### `say [TEXT] as [STYLE]`\n\nSays it.\n\n| Property'));
  assert.ok(readme.endsWith('<!-- END GENERATED BLOCKS -->\n\nEnd\n'));
  assert.ok(readme.includes('| `TEXT` | String, default: `a\\|b\\n\\`c\\`` |\n| `STYLE` | String |'));
  assert.ok(readme.includes('Cost: $& and $1.'), 'Replacement patterns must stay as written');
  await write('README.md', '# Demo\n');
  assert.match(run('readme', 'build').stderr, /does not contain the generated block markers/);
});

test('settings choose the files and the details', async t => {
  const {read, run, write} = await fixture(t);
  await write('docs/blocks.md', await read('README.md'));
  const original = await read('README.md');
  const files = ['docs/blocks.md'];
  await write(SETTINGS, {readme: {files, hiddenBlocks: 'label', featureFlags: true, menus: true, collapse: true}});
  assert.equal(run('readme', 'build').status, 0);
  const reference = await read('docs/blocks.md');
  for (const text of ['| Feature flag | `OLD_MVP` |', '| Palette | Hidden (legacy compatibility) |', 'menu: `fixed`', '<details>']) {
    assert.ok(reference.includes(text), text);
  }
  assert.equal(await read('README.md'), original);
  await write(SETTINGS, {readme: {files, hiddenBlocks: 'omit'}});
  assert.equal(run('readme', 'build').status, 0);
  assert.ok(!(await read('docs/blocks.md')).includes('### `old`'));
});

test('misspelled or unsafe settings are rejected', async t => {
  const {run, write} = await fixture(t);
  /** @type {[unknown, RegExp][]} */
  const cases = [
    [{readmes: {}}, /Unknown section/],
    [{readme: {file: ['README.md']}}, /Unknown setting in extension-tools.json: readme.file/],
    [{readme: {menus: 'yes'}}, /wrong type/],
    [{readme: {files: 'README.md'}}, /wrong type/],
    [{readme: {hiddenBlocks: 'hide'}}, /must be one of/],
    [{readme: {files: ['../README.md']}}, /stay inside the repository/],
    [[], /must be an object/]
  ];
  for (const [settings, reason] of cases) {
    await write(SETTINGS, settings);
    const result = run('readme', 'build');
    assert.equal(result.status, 1);
    assert.match(result.stderr, reason);
  }
});

test('the Pages artifact holds the site, the build and direct downloads', async t => {
  const {edit, file, read, run, write} = await fixture(t);
  assert.equal(run('pages').status, 1, 'A missing sample must stop the artifact');
  assert.equal(run('samples', 'build').status, 0);
  await write('_site/left-over.txt', 'old');
  await write('samples/public/lab.html', 'lab');
  await write('schemas/a.json', '{}');
  await edit('samples/manifest.json', m => { m.publicAssets = ['samples/public/lab.html']; });
  await write(SETTINGS, {pages: {include: [{from: 'schemas', to: 'schema'}]}});
  const built = run('pages');
  assert.equal(built.status, 0, built.stderr);
  for (const name of ['index.html', 'dist/demo.js', 'samples/first.sb3', 'samples/public/lab.html', 'schema/a.json']) {
    await access(file(`_site/${name}`));
  }
  assert.equal(await read('_site/samples/first.sb3'), await read('samples/first.sb3'));
  for (const name of ['left-over.txt', 'samples/first/project.json']) {
    await assert.rejects(access(file(`_site/${name}`)), {code: 'ENOENT'});
  }
});

test('an unknown command explains the usage', async t => {
  const {run} = await fixture(t);
  const result = run('samples', 'chek');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage: turbowarp-extension-tools/);
  assert.equal(run('--help').status, 0);
});
