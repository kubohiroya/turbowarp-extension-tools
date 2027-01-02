import {execFile} from 'node:child_process';
import {access, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual, promisify} from 'node:util';
import {inside, optional, readJSON} from './config.js';

const POLICY_FILE = 'repo-policy.json';
const BUILD_PROFILE_FILE = 'extension-build.json';
const NODE_RANGES = ['>=24', '^22.18.0 || >=24'];

/** The sections that every README has unless repo-policy.json says otherwise. */
const README_SECTIONS = ['What it does', 'Requirements and safety', 'Block reference'];
/** What a README may leave out if repo-policy.json says so. */
const README_PARTS = ['generatedBlocks', 'pinnedExample', 'bundle'];

/** What a package built with the standard profile carries so that a host can rebuild it. */
const REBUILD_FILES = [
  'dist/extension-development.json', 'dist/extension-manifest.json', 'dist/extension-package.json',
  'extension-build.json', 'src/extension-config.json', 'lib-module/extension-config.json',
  'vite.config.ts', 'tsconfig.json', 'tsconfig.module.json', 'pnpm-workspace.yaml'
];

/**
 * @typedef {{
 *   root: string,
 *   policy: any,
 *   metadata: any,
 *   readme: string,
 *   readmeJa: string,
 *   settings: {file: string, slug: string, license?: string, [key: string]: any},
 *   check: (ok: unknown, message: string) => void
 * }} Context
 */

/**
 * Check what every extension repository of the family has in common: package.json, the READMEs,
 * the license and the npm package. All problems are reported at once.
 * @param {string} root
 * @param {{log?: (message: string) => void}} [options]
 */
export async function checkRepository(root, {log = () => {}} = {}) {
  /** @type {string[]} */
  const errors = [];
  const read = (/** @type {string} */ file) => readFile(inside(root, file), 'utf8');
  const policy = await readJSON(inside(root, POLICY_FILE));
  const {canonicalReadme, localizedReadmes} = policy;
  if (!filled(canonicalReadme) || !filled(localizedReadmes?.ja)) {
    throw new Error(`${POLICY_FILE} must name canonicalReadme and localizedReadmes.ja`);
  }
  /** @type {Context} */
  const context = {
    root,
    policy,
    metadata: await readJSON(inside(root, 'package.json')),
    readme: await read(canonicalReadme),
    readmeJa: await read(localizedReadmes.ja),
    settings: await readSettings(root),
    check: (ok, message) => { if (!ok) errors.push(message); }
  };
  const standardBuild = await checkBuildProfile(context);

  checkPolicy(context);
  checkPackage(context);
  checkReadmes(context);
  checkLicense(context, await read('LICENSE'));
  if (standardBuild) await checkSamples(context);
  await checkFamilyPage(context);
  await checkPackedFiles(context, standardBuild ? REBUILD_FILES : []);
  await access(inside(root, 'pnpm-lock.yaml'));

  if (errors.length > 0) throw new Error(`Repository policy check failed:\n- ${errors.join('\n- ')}`);
  log('Repository policy is aligned.');
}

/**
 * The extension's own settings. Older extensions keep them in a TypeScript module, which is read
 * as text so that checking a repository never runs its code.
 * @param {string} root
 */
async function readSettings(root) {
  const json = await optional(readJSON(inside(root, 'src/extension-config.json')));
  if (json) return {...json, file: 'src/extension-config.json'};
  const file = 'src/config.ts';
  const source = await readFile(inside(root, file), 'utf8');
  const value = (/** @type {string} */ key) =>
    new RegExp(`^\\s*(?:export const extensionConfig = \\{\\s*)?${key}: (['"])([^'"]+)\\1`, 'mu').exec(source)?.[2];
  const slug = value('slug');
  if (!slug) throw new Error(`${file} must define slug`);
  return {file, slug, license: value('license')};
}

/**
 * extension-build.json asks a host to rebuild the extension from static data. Its format belongs
 * to extension-manifest, so the version installed in the repository reads it. A package that lists
 * the file must have it: deleting it may not turn the checks off.
 * @param {Context} context
 */
async function checkBuildProfile({root, metadata}) {
  const reading = readJSON(inside(root, BUILD_PROFILE_FILE));
  const given = await (metadata.files?.includes(BUILD_PROFILE_FILE) ? reading : optional(reading));
  if (given === undefined) return false;
  const entry = createRequire(path.join(root, 'package.json'))
    .resolve('@kubohiroya/turbowarp-extension-manifest/build-profile');
  const {parseExtensionBuildProfile, parseExtensionBuildSettings} = await import(pathToFileURL(entry).href);
  const profile = parseExtensionBuildProfile(given);
  parseExtensionBuildSettings(await readJSON(inside(root, profile.settings)));
  await Promise.all([profile.entry, profile.blocks, profile.lockfile].map(file => access(inside(root, file))));
  return true;
}

/** @param {unknown} value */
const filled = value => typeof value === 'string' && value.trim().length > 0;

/** @param {Context} context */
function checkPolicy({policy, check}) {
  check(policy.schemaVersion === 1, `${POLICY_FILE} schemaVersion must be 1`);
  check(filled(policy.productName), `${POLICY_FILE} productName must name this product`);
  check(filled(policy.author?.name), `${POLICY_FILE} author.name must name the author of this repository`);
  check(
    /^[\w.-]+\/[\w.-]+$/u.test(policy.repository ?? ''),
    `${POLICY_FILE} repository must be the GitHub owner/name of this repository`
  );
  check(policy.licensePolicy === 'mpl-2.0', `${POLICY_FILE} licensePolicy must be mpl-2.0`);
  check(
    /^pnpm(?:@\d+\.\d+\.\d+)?$/u.test(policy.packageManager ?? ''),
    `${POLICY_FILE} packageManager must be pnpm, or pnpm@ and an exact version`
  );
  check(policy.node?.minimum === '24', `${POLICY_FILE} node.minimum must be 24`);
  check(
    policy.node?.range === undefined || NODE_RANGES.includes(policy.node.range),
    `${POLICY_FILE} node.range must be one of ${NODE_RANGES.join(', ')}`
  );
  check(
    Array.isArray(policy.requiredFiles) && policy.requiredFiles.length > 0,
    `${POLICY_FILE} requiredFiles must list the files that the package carries`
  );
  check(
    Array.isArray(policy.migrationChecklist) && policy.migrationChecklist.length > 0,
    `${POLICY_FILE} must include a migration checklist`
  );
}

/** @param {Context} context */
function checkPackage({policy, metadata, check}) {
  check(isDeepStrictEqual(metadata.author, policy.author), `package.json author must match ${POLICY_FILE} author`);
  for (const key of ['description', 'license', 'homepage', 'packageManager']) {
    check(filled(metadata[key]), `package.json ${key} must be a non-empty string`);
  }
  check(metadata.license === 'MPL-2.0', 'package.json license must be MPL-2.0');
  check(metadata.packageManager?.startsWith('pnpm@'), 'package.json packageManager must pin pnpm exactly');
  if (policy.packageManager?.includes('@')) {
    check(
      metadata.packageManager === policy.packageManager,
      `package.json packageManager must be ${policy.packageManager}, as in ${POLICY_FILE}`
    );
  }
  const range = policy.node?.range ?? '>=24';
  check(metadata.engines?.node === range, `package.json engines.node must be ${range}`);
  check(
    metadata.repository?.url === `git+https://github.com/${policy.repository}.git`,
    `package.json repository.url must be git+https://github.com/<${POLICY_FILE} repository>.git`
  );
  check(
    metadata.bugs?.url === `https://github.com/${policy.repository}/issues`,
    `package.json bugs.url must be https://github.com/<${POLICY_FILE} repository>/issues`
  );
  for (const file of new Set([...policy.requiredFiles ?? [], 'dist/'])) {
    check(metadata.files?.includes(file), `package.json files must include ${file}`);
  }
  for (const command of ['docs:check', 'check', 'check:dist']) {
    check(!/\bnpm run\b/u.test(metadata.scripts?.[command] ?? ''), `package.json ${command} must use pnpm run`);
  }
}

/**
 * A README that is organized differently says so under `readme` in repo-policy.json. What it
 * declares must be true: a difference that no longer exists is a problem too.
 * @param {Context} context
 */
function checkReadmes({policy, metadata, readme, readmeJa, settings, check}) {
  const count = (/** @type {string} */ text) => readme.split(text).length - 1;
  const lines = readme.split('\n').map(line => line.trimEnd());
  const {headings = {}, ...parts} = policy.readme ?? {};
  for (const key of Object.keys(headings)) {
    check(README_SECTIONS.includes(key), `${POLICY_FILE} readme.headings may only name ${README_SECTIONS.join(', ')}`);
  }
  for (const [key, value] of Object.entries(parts)) {
    check(
      README_PARTS.includes(key) && value === false,
      `${POLICY_FILE} readme.${key} is not valid: only ${README_PARTS.join(', ')} can be set, and only to false`
    );
  }
  /** @param {string} part @param {boolean} present @param {string} rule @param {string} name */
  const checkPart = (part, present, rule, name) => parts[part] === false
    ? check(!present, `${POLICY_FILE} readme.${part} is false, but README.md has ${name}`)
    : check(present, rule);

  check(readme.startsWith(`# ${policy.productName}\n`), `README.md H1 must match ${POLICY_FILE} productName`);
  check(readme.includes('[日本語](README.ja.md)'), 'README.md must link to README.ja.md');
  for (const section of README_SECTIONS) {
    const heading = headings[section];
    if (heading === undefined) {
      check(readme.includes(`## ${section}`), `README.md must include the heading ${section}`);
      continue;
    }
    check(
      !lines.includes(`## ${section}`),
      `${POLICY_FILE} readme.headings replaces ${section}, but README.md has that heading`
    );
    if (heading === false) continue;
    check(
      filled(heading) && lines.includes(`## ${heading}`),
      `README.md must include the heading ${heading}, which ${POLICY_FILE} names for ${section}`
    );
  }
  for (const [marker, name] of [['BEGIN', 'start'], ['END', 'end']]) {
    const found = count(`<!-- ${marker} GENERATED BLOCKS -->`);
    checkPart(
      'generatedBlocks', parts.generatedBlocks === false ? found > 0 : found === 1,
      `README.md must contain exactly one generated block ${name} marker`, `a generated block ${name} marker`
    );
  }
  const pinned = `${metadata.name}@${metadata.version}`;
  checkPart(
    'pinnedExample',
    readme.includes(parts.pinnedExample === false ? `${metadata.name}@` : pinned),
    'README.md must include a version-pinned package example', 'a package example with a version'
  );
  check(readme.includes('MPL-2.0'), 'README.md License section must include MPL-2.0');
  const bundle = `dist/${settings.slug}.js`;
  checkPart('bundle', readme.includes(bundle), `README.md must document ${bundle}`, bundle);
  check(readmeJa.startsWith(`# ${policy.productName}\n`), 'README.ja.md must mirror the product H1');
}

/** @param {Context} context @param {string} license */
function checkLicense({settings, check}, license) {
  check(
    license.startsWith('Mozilla Public License Version 2.0\n=================================='),
    'LICENSE must contain the Mozilla Public License Version 2.0 full text'
  );
  check(
    license.includes('Exhibit A - Source Code Form License Notice'),
    'LICENSE must include the MPL-2.0 Exhibit A text'
  );
  check(settings.license === 'MPL-2.0', `${settings.file} must expose MPL-2.0 bundle metadata`);
}

/** @param {Context} context */
async function checkSamples({root, settings, check}) {
  const {extension} = await readJSON(inside(root, 'samples/manifest.json'));
  const bundle = `dist/${settings.slug}.js`;
  check(
    extension?.id === settings.id && extension.bundle === bundle && extension.unsandboxed === settings.unsandboxed,
    `samples/manifest.json extension must be ${settings.id}, ${bundle} and unsandboxed: ${settings.unsandboxed}, as in ${settings.file}`
  );
}

/**
 * The family dashboard takes a package's summary from the first paragraph of its READMEs and its
 * mark from the block icon. A repository that names both in repo-policy.json is held to that shape.
 * @param {Context} context
 */
async function checkFamilyPage({root, policy, metadata, readme, readmeJa, settings, check}) {
  const {blockIcon, sharedSiteHeader} = policy;
  if (blockIcon === undefined && sharedSiteHeader === undefined) return;
  if (!filled(blockIcon) || !filled(sharedSiteHeader)) {
    check(false, `${POLICY_FILE} must name both blockIcon and sharedSiteHeader, or neither`);
    return;
  }

  // Only the opening counts: a README may quote the switcher and the icon further down.
  check(
    opening(readme).includes('English | [日本語](README.ja.md)'),
    'README.md must open with the language switcher English | [日本語](README.ja.md)'
  );
  check(
    opening(readmeJa).includes('[English](README.md) | 日本語'),
    'README.ja.md must open with the language switcher [English](README.md) | 日本語'
  );
  for (const [name, markdown] of Object.entries({'README.md': readme, 'README.ja.md': readmeJa})) {
    check(opening(markdown).includes(`<img src="${blockIcon}"`), `${name} must show ${blockIcon} under the title`);
    check(summaryParagraph(markdown), `${name} must open with one paragraph of prose for the package list`);
  }

  // The entry may be the file or a directory above it. `npm pack` proves that the icon ships.
  const carried = (metadata.files ?? []).some((/** @type {string} */ entry) => {
    const directory = entry.replace(/\/+$/u, '');
    return directory === blockIcon || blockIcon.startsWith(`${directory}/`);
  });
  check(carried, `package.json files must carry ${blockIcon} so the block icon ships with the package`);

  const icon = await readFile(inside(root, blockIcon), 'utf8');
  check(icon.trimStart().startsWith('<svg'), `${blockIcon} must be a plain SVG document`);
  check(/viewBox=/u.test(icon), `${blockIcon} must declare a viewBox so it scales with its container`);
  check(
    !/<script|<foreignObject|\son\w+\s*=|javascript:/iu.test(icon),
    `${blockIcon} must contain no script, foreignObject, event handler or javascript: URL; the package list inlines it and refuses anything else`
  );
  const encoded = /^data:image\/svg\+xml;base64,([A-Za-z0-9+/]+={0,2})$/u.exec(settings.blockIconURI ?? '')?.[1];
  check(encoded, `${settings.file} blockIconURI must be a self-contained data:image/svg+xml;base64 URI`);
  check(
    icon.trim() === Buffer.from(encoded ?? '', 'base64').toString('utf8').trim(),
    `${blockIcon} must show the same drawing as blockIconURI in ${settings.file}`
  );

  const page = await readFile(inside(root, 'docs/index.html'), 'utf8');
  check(page.includes(sharedSiteHeader), `docs/index.html must load the shared family header ${sharedSiteHeader}`);
  const styles = [page, ...await linkedStyles(root, page)];
  check(
    styles.some(style => /color-scheme: ?light dark/u.test(style)),
    "docs/index.html or a stylesheet it links must declare color-scheme: light dark and follow the reader's preference"
  );
}

/** The stylesheets of the repository that docs/index.html links. @param {string} root @param {string} page */
async function linkedStyles(root, page) {
  const files = [...page.replace(/<!--.*?-->/gsu, '').matchAll(/<link\s[^>]*>/giu)]
    .filter(([tag]) => /\srel=(["']?)stylesheet\1[\s/>]/iu.test(tag))
    .map(([tag]) => /\shref=(["'])([^"'?#]+)[^"']*\1/iu.exec(tag)?.[2])
    .filter(href => href !== undefined && !/^(?:[a-z][a-z\d+.-]*:|\/)/iu.test(href));
  return Promise.all(files.map(async file => {
    const css = await optional(readFile(inside(root, path.join('docs', file ?? '')), 'utf8'));
    return (css ?? '').replace(/\/\*.*?\*\//gsu, '');
  }));
}

/** Everything between the product H1 and the first section heading. @param {string} markdown */
function opening(markdown) {
  const lines = markdown.split('\n');
  const rest = lines.slice(lines.findIndex(line => /^#\s/u.test(line)) + 1);
  const end = rest.findIndex(line => /^##\s/u.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/**
 * The first paragraph under the title, found the way the dashboard finds it: the icon and the
 * language switcher are skipped. A list, table or badge row there leaves no summary.
 * @param {string} markdown
 */
function summaryParagraph(markdown) {
  const heading = /^#{1,6}\s/u;
  const skipped = [/^!?\[!\[/u, /^<!--/u, /^<\/?[a-z]/iu, /^[-*+]\s/u, /^\d+\.\s/u, /^>/u, /^\|/u, /^```/u];
  const navOnly = /^(english|日本語|ja|en|[|·・\s])+$/iu;
  const lines = markdown.split('\n').map(line => line.trim());
  /** @type {string[]} */
  const collected = [];
  for (const line of lines.slice(lines.findIndex(line => heading.test(line)) + 1)) {
    if (heading.test(line)) break;
    if (!line) {
      if (collected.length > 0) break;
      continue;
    }
    if (collected.length === 0) {
      if (skipped.some(pattern => pattern.test(line))) continue;
      const plain = line.replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1').replace(/[*_`]/gu, '').trim();
      if (!plain || navOnly.test(plain)) continue;
    }
    collected.push(line);
  }
  const text = collected.join(' ').trim();
  return text.length >= 8 ? text : null;
}

/** @param {Context} context @param {string[]} extra */
async function checkPackedFiles({root, policy, settings, check}, extra) {
  const {stdout} = await promisify(execFile)(
    'npm',
    ['pack', '--dry-run', '--ignore-scripts', '--foreground-scripts=false', '--json'],
    {cwd: root, maxBuffer: 64 * 1024 * 1024}
  );
  // npm reports an array or an object keyed by package name, depending on its version.
  const pack = Object.values(JSON.parse(stdout))[0];
  if (!pack) {
    check(false, 'npm pack must report a package');
    return;
  }
  const files = new Set(pack.files.map((/** @type {{path: string}} */ file) => file.path));
  const required = [...policy.requiredFiles ?? [], ...extra, ...policy.blockIcon ? [policy.blockIcon] : []];
  for (const file of new Set(required)) check(files.has(file), `npm pack must include ${file}`);
  check(files.has(`dist/${settings.slug}.js`), 'npm pack must include the generated extension bundle');
}
