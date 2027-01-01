import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {inside, readConfig, readJSON} from './config.js';
import {startupFlagsVariant, startupFlagsVariantPath, withSecurityMetadata} from './startup-flags.js';
import {zip} from './zip.js';

const ID = /^[a-zA-Z0-9]+$/;
const GALLERY = 'https://extensions.turbowarp.org';

/**
 * @typedef {{id: string, bundle?: string, sha256?: string, url?: string, unsandboxed?: boolean}} Dependency
 * @typedef {{name: string, dependencies?: Dependency[], extensions?: Record<string, string | null>, extensionURLs?: Record<string, string>}} Sample
 * @typedef {{
 *   baseURL: string,
 *   extension: {id: string, bundle: string, unsandboxed: boolean, startupFlags?: Record<string, unknown>, dependencies?: Dependency[]},
 *   samples: Sample[], assets?: {path: string, sha256: string}[], publicAssets?: string[]
 * }} Manifest
 */

/** @param {'md5' | 'sha256'} algorithm @param {Buffer} data */
const digest = (algorithm, data) => createHash(algorithm).update(data).digest('hex');

/** @param {Buffer | string} code */
const dataURL = code => `data:application/javascript;base64,${Buffer.from(code).toString('base64')}`;

/** @param {string} root @returns {Promise<Manifest>} */
export const readManifest = root => readJSON(path.join(root, 'samples/manifest.json'));

/** @param {Manifest} manifest */
function checkManifest({baseURL, extension, samples}) {
  const base = new URL(baseURL);
  assert.equal(base.protocol, 'https:', 'baseURL must use https');
  assert.ok(base.href.endsWith('/'), 'baseURL must end with /');
  assert.match(extension.id, ID);
  assert.match(extension.bundle, /^dist\/[a-zA-Z0-9-]+\.js$/);
  assert.equal(typeof extension.unsandboxed, 'boolean', 'Declare the sandbox requirement explicitly');
  assert.ok(!extension.startupFlags || extension.unsandboxed, 'Startup flags require an unsandboxed sample');
  assert.ok(samples.length > 0, 'Provide at least one sample');
  const names = new Set();
  for (const {name} of samples) {
    assert.match(name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(!names.has(name), 'Sample names must be unique');
    names.add(name);
  }
}

/** @param {string} root @param {Manifest['extension']} extension */
async function readBundle(root, extension) {
  const bundle = await readFile(path.join(root, extension.bundle));
  assert.ok(bundle.includes(`// ID: ${extension.id}\n`), 'Bundle ID must match samples/manifest.json');
  return bundle;
}

/**
 * Write or check the startup-flags build. The Editor trusts it by the digest the catalog lists for it.
 * @param {string} root
 */
export async function buildStartupFlagsVariant(root, {check = false} = {}) {
  const manifest = await readManifest(root);
  checkManifest(manifest);
  const {extension} = manifest;
  if (!extension.startupFlags) return undefined;
  const code = Buffer.from(startupFlagsVariant((await readBundle(root, extension)).toString('utf8'), extension));
  const file = startupFlagsVariantPath(extension);
  if (check) {
    assert.ok((await readFile(path.join(root, file))).equals(code), `Stale ${file}; run the build`);
  } else {
    await writeFile(path.join(root, file), code);
  }
  return code;
}

/**
 * The address under which a sample loads each other extension; null for one that Scratch has built in.
 * @param {string} root @param {Manifest} manifest @param {Sample} sample
 * @returns {Promise<[string, string | null][]>}
 */
async function readCompanions(root, manifest, sample) {
  /** @type {[string, string | null][]} */
  const companions = [];
  for (const dep of [...manifest.extension.dependencies ?? [], ...sample.dependencies ?? []]) {
    assert.match(dep.id, ID);
    if (dep.bundle) {
      assert.match(dep.bundle, /^samples\/dependencies\/[a-zA-Z0-9-]+\.js$/);
      const source = await readFile(path.join(root, dep.bundle));
      assert.equal(digest('sha256', source), dep.sha256, `Dependency checksum: ${dep.id}`);
      assert.ok(source.includes(`// ID: ${dep.id}\n`), `Dependency bundle ID: ${dep.id}`);
      if (dep.unsandboxed !== undefined) withSecurityMetadata(source.toString('utf8'), dep);
      // Embed the official build as is, so that its digest matches the catalog and the Editor trusts it.
      companions.push([dep.id, dataURL(source)]);
    } else {
      assert.equal(new URL(String(dep.url)).origin, GALLERY, `Embed ${dep.id}, or use the TurboWarp gallery`);
      companions.push([dep.id, String(dep.url)]);
    }
  }
  for (const [id, url] of Object.entries({...sample.extensions, ...sample.extensionURLs})) {
    assert.match(id, ID);
    assert.ok(url === null || url.startsWith('https://'), `Link other extensions over https: ${id}`);
    companions.push([id, url]);
  }
  const ids = [manifest.extension.id, ...companions.map(([id]) => id)];
  assert.equal(new Set(ids).size, ids.length, `An extension is listed twice in ${sample.name}`);
  return companions;
}

/**
 * A sample must store each argument where the editor stores it: a dropdown that does not accept
 * reporters is a field on the block, everything else is an input. The VM keeps both, but the editor
 * ignores an input it does not know, and then refuses to open the block's form.
 * @param {string} id @param {any} block @param {any} definition @param {Record<string, any>} menus
 */
function checkArgumentStorage(id, block, definition, menus) {
  // A dynamic block has its own arguments, in its mutation. A block with a + and - keeps them there in
  // its own form, which only the extension can read, so its extra arguments are left to the extension.
  const info = block.mutation?.blockInfo;
  const dynamic = typeof info === 'string' ? JSON.parse(info) : info;
  const declared = (dynamic ?? definition).arguments ?? {};
  const fields = new Set();
  const inputs = new Set();
  const required = [];
  for (const [name, argument] of Object.entries(declared)) {
    if (argument.type === 'image') continue;
    const isField = argument.menu !== undefined && !menus[argument.menu]?.acceptReporters;
    (isField ? fields : inputs).add(name);
    // The editor leaves out an empty boolean slot.
    if (isField || String(argument.type).toLowerCase() !== 'boolean') required.push(name);
  }
  const open = block.mutation !== undefined && !dynamic;
  const message = `Arguments of ${id} differ from ${definition.opcode}`;
  for (const name of Object.keys(block.fields)) assert.ok(fields.has(name) || (open && !inputs.has(name)), `${message}: field ${name}`);
  for (const name of Object.keys(block.inputs)) {
    if (!/^SUBSTACK\d*$/.test(name)) assert.ok(inputs.has(name) || (open && !fields.has(name)), `${message}: input ${name}`);
  }
  for (const name of required) {
    assert.ok(Object.hasOwn(block.fields, name) || Object.hasOwn(block.inputs, name), `${message}: ${name} is missing`);
  }
}

/**
 * Check a project's blocks, and return the extension prefixes they use.
 * @param {any} project @param {string} extensionId @param {any} definitions @param {string} name
 */
function checkBlocks(project, extensionId, definitions, name) {
  const opcodes = new Map(definitions.blocks.filter((/** @type {any} */ block) => block.opcode)
    .map((/** @type {any} */ block) => [`${extensionId}_${block.opcode}`, block]));
  const menuOpcodes = new Set(definitions.blocks.flatMap((/** @type {any} */ block) =>
    Object.values(block.arguments ?? {}).filter(arg => arg.menu).map(arg => `${extensionId}_menu_${arg.menu}`)));
  const used = new Set();
  let extensionBlocks = 0;
  for (const {blocks} of project.targets) {
    for (const [id, block] of Object.entries(blocks)) {
      // A variable or list on the workspace is stored as an array, without connections.
      if (Array.isArray(block)) continue;
      used.add(block.opcode.split('_')[0]);
      if (block.opcode.startsWith(`${extensionId}_`)) {
        const definition = opcodes.get(block.opcode);
        assert.ok(definition || menuOpcodes.has(block.opcode), `Unknown extension opcode: ${block.opcode}`);
        if (definition) {
          checkArgumentStorage(id, block, definition, definitions.menus ?? {});
          extensionBlocks++;
        }
      }
      for (const reference of [block.next, block.parent]) {
        assert.ok(reference === null || Object.hasOwn(blocks, reference), `Broken block reference in ${id}`);
      }
      for (const input of Object.values(block.inputs)) {
        for (const reference of input.slice(1)) {
          if (typeof reference === 'string') assert.ok(Object.hasOwn(blocks, reference), `Broken input in ${id}`);
        }
      }
    }
  }
  assert.ok(extensionBlocks > 0, `Each sample must use this extension: ${name}`);
  return used;
}

/**
 * Build, or check, every sample listed in samples/manifest.json.
 * @param {string} root
 * @param {{check?: boolean, log?: (message: string) => void}} [options]
 */
export async function buildSamples(root, {check = false, log = () => {}} = {}) {
  const {samples: {extensionOrder}} = await readConfig(root);
  const manifest = await readManifest(root);
  checkManifest(manifest);
  const {extension} = manifest;
  const bundle = await readBundle(root, extension);
  for (const asset of manifest.assets ?? []) {
    assert.ok(asset.path.startsWith('samples/assets/'), `Sample assets belong in samples/assets/: ${asset.path}`);
    assert.equal(digest('sha256', await readFile(inside(root, asset.path))), asset.sha256, `Sample asset checksum: ${asset.path}`);
  }
  const definitions = await readJSON(path.join(root, 'src/block-definitions.json'));
  // Embed the distributed file as is: TurboWarp Plus Editor compares its bytes with the npm release
  // and opens an official build without a question. Any added line would make it a different file.
  const embedded = await buildStartupFlagsVariant(root, {check}) ?? bundle;
  for (const sample of manifest.samples) {
    const source = path.join(root, 'samples', sample.name);
    const project = await readJSON(path.join(source, 'project.json'));
    assert.equal(project.targets.filter((/** @type {any} */ target) => target.isStage).length, 1, 'A project has one stage');
    assert.equal(project.targets[0].isStage, true, 'The stage comes first');
    const used = checkBlocks(project, extension.id, definitions, sample.name);
    /** @type {Map<string, Buffer>} */
    const entries = new Map();
    for (const target of project.targets) {
      for (const asset of [...target.costumes, ...target.sounds]) {
        assert.equal(path.basename(asset.md5ext), asset.md5ext, 'Assets must be local filenames');
        const data = await readFile(path.join(source, asset.md5ext));
        asset.assetId = digest('md5', data);
        asset.md5ext = `${asset.assetId}.${asset.dataFormat}`;
        entries.set(asset.md5ext, data);
      }
    }
    const companions = await readCompanions(root, manifest, sample);
    for (const [id] of companions) {
      assert.ok(used.has(id), `No block of ${id} in ${sample.name}: TurboWarp would not load it`);
    }
    /** @type {[string, string | null]} */
    const self = [extension.id, dataURL(embedded)];
    const selfFirst = [self, ...companions];
    const selfLast = [...companions, self];
    project.extensions = (extensionOrder === 'self-first' ? selfFirst : selfLast).map(([id]) => id);
    project.extensionURLs = Object.fromEntries(
      (extensionOrder === 'dependencies-first' ? selfLast : selfFirst).filter(([, url]) => url !== null)
    );
    entries.set('project.json', Buffer.from(`${JSON.stringify(project)}\n`));
    const file = `samples/${sample.name}.sb3`;
    const archive = zip(entries);
    if (check) {
      // Not deepEqual: on a mismatch it describes every byte, which takes minutes for a real sample.
      assert.ok((await readFile(path.join(root, file))).equals(archive), `Stale sample: ${sample.name}; run samples:build`);
    } else {
      await writeFile(path.join(root, file), archive);
    }
    log(`${check ? 'Verified' : 'Built'} ${file}`);
  }
}
