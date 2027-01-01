import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {fileURLToPath} from 'node:url';

const BIN = fileURLToPath(new URL('../bin/turbowarp-extension-tools.js', import.meta.url));

/** @param {string | Buffer} data */
export const sha256 = data => createHash('sha256').update(data).digest('hex');
/** @param {string} id */
export const bundleOf = id => `// Name: ${id}\n// ID: ${id}\n// License: MPL-2.0\n\nglobalThis.loaded = '${id}';\n`;

/** @param {string} opcode @param {object} [more] */
export const block = (opcode, more) => ({
  opcode, next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: 0, ...more
});

/** @param {Record<string, unknown>} blocks */
export function projectOf(blocks) {
  const costume = {name: 'backdrop', assetId: '', md5ext: 'backdrop.svg', dataFormat: 'svg'};
  const target = {variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, sounds: []};
  return {
    targets: [
      {...target, isStage: true, name: 'Stage', blocks: {}, costumes: [costume]},
      {...target, isStage: false, name: 'Cat', blocks, costumes: [costume]}
    ],
    monitors: [], extensions: [], meta: {semver: '3.0.0'}
  };
}

/** A small extension repository with one sample. @param {import('node:test').TestContext} t */
export async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'extension-tools-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const file = (/** @type {string} */ name) => path.join(root, name);
  const write = async (/** @type {string} */ name, /** @type {unknown} */ value) => {
    await mkdir(path.dirname(file(name)), {recursive: true});
    await writeFile(file(name), typeof value === 'string' || Buffer.isBuffer(value) ? value : `${JSON.stringify(value)}\n`);
  };
  const read = (/** @type {string} */ name) => readFile(file(name), 'utf8');
  const json = async (/** @type {string} */ name) => JSON.parse(await read(name));
  /** @param {string} name @param {(value: any) => void} change */
  const edit = async (name, change) => {
    const value = await json(name);
    change(value);
    await write(name, value);
  };
  const run = (/** @type {string[]} */ ...args) =>
    spawnSync(process.execPath, [BIN, ...args], {cwd: root, encoding: 'utf8', timeout: 30_000});

  await write('dist/demo.js', bundleOf('demo'));
  await write('docs/index.html', '<!doctype html>');
  await write('src/block-definitions.json', {
    menus: {fixed: {acceptReporters: false, items: ['a']}, open: {acceptReporters: true, items: ['a']}},
    blocks: [
      {
        opcode: 'say', blockType: 'COMMAND', text: 'say [TEXT] as [STYLE]', description: 'Says it.',
        arguments: {TEXT: {type: 'STRING', defaultValue: 'a|b\n`c`'}, STYLE: {type: 'STRING', menu: 'fixed'}}
      },
      {opcode: 'when', blockType: 'HAT', text: 'when [READY]', description: 'Starts.', arguments: {READY: {type: 'BOOLEAN'}}},
      {opcode: 'old', blockType: 'REPORTER', text: 'old', description: 'Cost: $& and $1.', hideFromPalette: true, featureFlag: 'OLD_MVP'}
    ]
  });
  await write('samples/manifest.json', {
    baseURL: 'https://example.com/demo/',
    extension: {id: 'demo', bundle: 'dist/demo.js', unsandboxed: true},
    samples: [{name: 'first'}]
  });
  await write('samples/first/project.json', projectOf({
    a: block('demo_say', {next: 'b', inputs: {TEXT: [1, [10, 'hi']]}, fields: {STYLE: ['a', null]}}),
    b: block('pen_clear', {parent: 'a', topLevel: false}),
    loose: [12, 'score', 'id', 10, 10]
  }));
  await write('samples/first/backdrop.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>\n');
  await write('README.md', '# Demo\n\n<!-- BEGIN GENERATED BLOCKS -->\n<!-- END GENERATED BLOCKS -->\n\nEnd\n');
  return {root, file, write, read, json, edit, run};
}

/** Read one entry of a stored ZIP. @param {Buffer} bytes @param {string} name */
export function entry(bytes, name) {
  for (let offset = 0; bytes.readUInt32LE(offset) === 0x04034b50;) {
    const length = bytes.readUInt32LE(offset + 18);
    const nameEnd = offset + 30 + bytes.readUInt16LE(offset + 26);
    if (bytes.subarray(offset + 30, nameEnd).toString() === name) return bytes.subarray(nameEnd, nameEnd + length);
    offset = nameEnd + length;
  }
  throw new Error(`No ${name} in the archive`);
}
