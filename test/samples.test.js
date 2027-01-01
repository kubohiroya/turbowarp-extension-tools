import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {block, bundleOf, entry, fixture, projectOf, sha256} from './fixture.js';

const MANIFEST = 'samples/manifest.json';
const PROJECT = 'samples/first/project.json';
const SB3 = 'samples/first.sb3';

/** @param {import('node:child_process').SpawnSyncReturns<string>} result @param {RegExp} reason */
function rejected(result, reason) {
  assert.equal(result.signal, null, 'The command did not finish in time.');
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, reason);
}

/** @param {{status: number | null, stderr: string}} result */
const succeeded = result => assert.equal(result.status, 0, result.stderr);

test('samples are reproducible, and embed the distributed file byte for byte', async t => {
  const {file, run} = await fixture(t);
  succeeded(run('samples', 'build'));
  const first = await readFile(file(SB3));
  succeeded(run('samples', 'build'));
  assert.ok(first.equals(await readFile(file(SB3))));
  succeeded(run('samples', 'check'));
  execFileSync('unzip', ['-tq', file(SB3)]);
  const project = JSON.parse(entry(first, 'project.json').toString());
  assert.deepEqual(project.extensions, ['demo']);
  const [type, code] = project.extensionURLs.demo.split(',');
  assert.equal(type, 'data:application/javascript;base64');
  assert.ok(Buffer.from(code, 'base64').equals(await readFile(file('dist/demo.js'))));
});

test('a stale sample fails the check at once, and is not overwritten', async t => {
  const {file, run, write} = await fixture(t);
  succeeded(run('samples', 'build'));
  const before = await readFile(file(SB3));
  await write('samples/first/backdrop.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n');
  rejected(run('samples', 'check'), /Stale sample: first/);
  assert.ok(before.equals(await readFile(file(SB3))));
  // Comparing archives of this size byte by byte in a message used to take minutes.
  await write(SB3, randomBytes(200_000));
  rejected(run('samples', 'check'), /Stale sample: first/);
});

test('a missing sample fails the check', async t => {
  const {run} = await fixture(t);
  rejected(run('samples', 'check'), /ENOENT/);
});

test('broken projects are rejected', async t => {
  const {edit, run, write} = await fixture(t);
  /** @type {[Record<string, unknown>, RegExp][]} */
  const cases = [
    [{a: block('demo_gone')}, /Unknown extension opcode: demo_gone/],
    [{a: block('demo_old', {next: 'missing'})}, /Broken block reference in a/],
    [{a: block('demo_say', {inputs: {TEXT: [1, 'missing']}, fields: {STYLE: ['a', null]}})}, /Broken input in a/],
    [{a: block('pen_clear')}, /Each sample must use this extension/],
    [{a: block('demo_say', {inputs: {TEXT: [1, [10, '']], STYLE: [1, [10, 'a']]}})}, /differ from say: input STYLE/],
    [{a: block('demo_say', {inputs: {TEXT: [1, [10, '']]}})}, /STYLE is missing/]
  ];
  for (const [blocks, reason] of cases) {
    await write(PROJECT, projectOf(blocks));
    rejected(run('samples', 'build'), reason);
  }
  await write(PROJECT, projectOf({a: block('demo_when')}));
  succeeded(run('samples', 'build'));
  await edit(PROJECT, project => { project.targets[1].costumes[0].md5ext = '../backdrop.svg'; });
  rejected(run('samples', 'build'), /Assets must be local filenames/);
});

test('blocks that carry their own arguments are checked against them', async t => {
  const {run, write} = await fixture(t);
  const blockInfo = {arguments: {ICON: {type: 'image'}, NAME: {type: 'string'}}};
  await write(PROJECT, projectOf({a: block('demo_old', {inputs: {NAME: [1, [10, '']]}, mutation: {blockInfo}})}));
  succeeded(run('samples', 'build'));
  await write(PROJECT, projectOf({a: block('demo_old', {fields: {NAME: ['', null]}, mutation: {blockInfo}})}));
  rejected(run('samples', 'build'), /field NAME/);
  // The + and - of a block add arguments that only the extension can describe.
  await write(PROJECT, projectOf({a: block('demo_old', {inputs: {v1: [1, [10, '']]}, mutation: {ids: '["v1"]'}})}));
  succeeded(run('samples', 'build'));
});

test('invalid manifests are rejected', async t => {
  const {edit, json, run, write} = await fixture(t);
  const original = await json(MANIFEST);
  /** @type {[(manifest: any) => void, RegExp][]} */
  const cases = [
    [m => { m.extension.id = 'wrongid'; }, /Bundle ID must match/],
    [m => { m.baseURL = 'http://example.com/'; }, /must use https/],
    [m => { m.baseURL = 'https://example.com/demo'; }, /must end with/],
    [m => { delete m.extension.unsandboxed; }, /Declare the sandbox requirement/],
    [m => { m.samples = []; }, /at least one sample/],
    [m => { m.samples.push(m.samples[0]); }, /must be unique/],
    [m => { m.samples[0].name = '../first'; }, /did not match/],
    [m => { m.extension.unsandboxed = false; m.extension.startupFlags = {DEMO: true}; }, /require an unsandboxed/],
    [m => { m.assets = [{path: 'samples/assets/../../README.md', sha256: ''}]; }, /asset checksum/],
    [m => { m.assets = [{path: 'samples/assets/../../../x', sha256: ''}]; }, /stay inside the repository/],
    [m => { m.samples[0].extensions = {pen: 'http://example.com/pen.js'}; }, /over https/]
  ];
  for (const [change, reason] of cases) {
    await write(MANIFEST, original);
    await edit(MANIFEST, change);
    rejected(run('samples', 'build'), reason);
  }
});

test('companion extensions are embedded, linked or built in, in the configured order', async t => {
  const {edit, file, run, write} = await fixture(t);
  const friend = bundleOf('friend');
  const gallery = 'https://extensions.turbowarp.org/a.js';
  await write('samples/dependencies/friend.js', friend);
  await edit(MANIFEST, m => {
    m.extension.dependencies = [{id: 'friend', bundle: 'samples/dependencies/friend.js', sha256: sha256(friend), unsandboxed: true}];
    m.samples[0].dependencies = [{id: 'gallery', url: gallery}];
    m.samples[0].extensions = {pen: null, linked: 'https://example.com/linked.js'};
  });
  await edit(PROJECT, project => {
    Object.assign(project.targets[1].blocks, {c: block('friend_x'), d: block('gallery_x'), e: block('linked_x')});
  });
  const others = ['friend', 'gallery', 'pen', 'linked'];
  const urls = others.filter(id => id !== 'pen');
  /** @type {[string, string[], string[]][]} */
  const orders = [
    ['standard', [...others, 'demo'], ['demo', ...urls]],
    ['dependencies-first', [...others, 'demo'], [...urls, 'demo']],
    ['self-first', ['demo', ...others], ['demo', ...urls]]
  ];
  for (const [extensionOrder, extensions, addresses] of orders) {
    await write('extension-tools.json', {samples: {extensionOrder}});
    succeeded(run('samples', 'build'));
    const project = JSON.parse(entry(await readFile(file(SB3)), 'project.json').toString());
    assert.deepEqual(project.extensions, extensions);
    assert.deepEqual(Object.keys(project.extensionURLs), addresses);
    assert.equal(Buffer.from(project.extensionURLs.friend.split(',')[1], 'base64').toString(), friend);
    assert.equal(project.extensionURLs.gallery, gallery);
  }
  await write('samples/dependencies/friend.js', `${friend}\n`);
  rejected(run('samples', 'build'), /Dependency checksum: friend/);
});

test('a companion without a block, listed twice, or from elsewhere is rejected', async t => {
  const {edit, run} = await fixture(t);
  await edit(MANIFEST, m => { m.samples[0].dependencies = [{id: 'unused', url: 'https://extensions.turbowarp.org/a.js'}]; });
  rejected(run('samples', 'build'), /No block of unused in first/);
  await edit(MANIFEST, m => { m.samples[0].dependencies.push(m.samples[0].dependencies[0]); });
  rejected(run('samples', 'build'), /listed twice/);
  await edit(MANIFEST, m => { m.samples[0].dependencies = [{id: 'pen', url: 'https://example.com/a.js'}]; });
  rejected(run('samples', 'build'), /Embed pen/);
});

test('a sample with startup flags embeds the startup-flags build', async t => {
  const {edit, file, read, run, write} = await fixture(t);
  await edit(MANIFEST, m => { m.extension.startupFlags = {DEMO_MVP: true}; });
  succeeded(run('samples', 'variant'));
  const variant = await read('dist/demo.startup-flags.js');
  assert.match(variant, /^\/\/ Name: demo\n\/\/ ID: demo\n\/\/ License: MPL-2.0\n\/\/ Unsandboxed: required\n/);
  succeeded(run('samples', 'build'));
  const project = JSON.parse(entry(await readFile(file(SB3)), 'project.json').toString());
  assert.equal(Buffer.from(project.extensionURLs.demo.split(',')[1], 'base64').toString(), variant);
  await write('dist/demo.startup-flags.js', `${variant}\n`);
  rejected(run('samples', 'check'), /Stale dist\/demo.startup-flags.js/);
});
