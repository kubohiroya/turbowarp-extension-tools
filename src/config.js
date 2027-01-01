import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';

export const CONFIG_FILE = 'extension-tools.json';

/**
 * @typedef {'standard' | 'dependencies-first' | 'self-first'} ExtensionOrder
 * @typedef {'show' | 'label' | 'omit'} HiddenBlocks
 * @typedef {{extensionOrder: ExtensionOrder}} SamplesConfig
 * @typedef {{files: string[], hiddenBlocks: HiddenBlocks, featureFlags: boolean, menus: boolean, collapse: boolean}} ReadmeConfig
 * @typedef {{source: string, include: (string | {from: string, to: string})[]}} PagesConfig
 * @typedef {{samples: SamplesConfig, readme: ReadmeConfig, pages: PagesConfig}} Config
 */

/** @type {Config} */
const DEFAULTS = {
  samples: {extensionOrder: 'standard'},
  readme: {files: ['README.md'], hiddenBlocks: 'show', featureFlags: false, menus: false, collapse: false},
  pages: {source: 'docs', include: []}
};

const CHOICES = {
  extensionOrder: ['standard', 'dependencies-first', 'self-first'],
  hiddenBlocks: ['show', 'label', 'omit']
};

/** @param {unknown} value */
const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Resolve a path from a settings file without leaving the repository.
 * @param {string} root
 * @param {string} file
 */
export function inside(root, file) {
  const resolved = path.resolve(root, file);
  const relative = path.relative(path.resolve(root), resolved);
  assert.ok(
    relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative),
    `Path must stay inside the repository: ${file}`
  );
  return resolved;
}

/** @param {string} file */
export async function readJSON(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

/**
 * Read a file that may be absent. Any other failure is an error.
 * @template T
 * @param {Promise<T>} reading
 * @returns {Promise<T | undefined>}
 */
export async function optional(reading) {
  try {
    return await reading;
  } catch (error) {
    if (/** @type {{code?: string}} */ (error).code === 'ENOENT') return undefined;
    throw error;
  }
}

/**
 * Settings are optional. A misspelled key must fail: ignoring it would silently change the output.
 * @param {string} root
 * @returns {Promise<Config>}
 */
export async function readConfig(root) {
  const given = await optional(readJSON(path.join(root, CONFIG_FILE))) ?? {};
  assert.ok(isObject(given), `${CONFIG_FILE} must be an object`);
  /** @type {any} */
  const defaults = DEFAULTS;
  /** @type {any} */
  const config = structuredClone(DEFAULTS);
  for (const [section, values] of Object.entries(given)) {
    if (section === '$schema') continue;
    assert.ok(Object.hasOwn(defaults, section), `Unknown section in ${CONFIG_FILE}: ${section}`);
    assert.ok(isObject(values), `${CONFIG_FILE}: ${section} must be an object`);
    for (const [key, value] of Object.entries(values)) {
      const name = `${section}.${key}`;
      assert.ok(Object.hasOwn(defaults[section], key), `Unknown setting in ${CONFIG_FILE}: ${name}`);
      const expected = defaults[section][key];
      assert.ok(
        Array.isArray(expected) ? Array.isArray(value) : typeof value === typeof expected,
        `${CONFIG_FILE}: ${name} has the wrong type`
      );
      const choices = CHOICES[/** @type {keyof typeof CHOICES} */ (key)];
      if (choices) assert.ok(choices.includes(value), `${CONFIG_FILE}: ${name} must be one of ${choices.join(', ')}`);
      config[section][key] = value;
    }
  }
  assert.ok(config.readme.files.length > 0, `${CONFIG_FILE}: readme.files must name a file`);
  for (const file of config.readme.files) assert.equal(typeof file, 'string', `${CONFIG_FILE}: readme.files must hold paths`);
  for (const entry of config.pages.include) {
    assert.ok(
      typeof entry === 'string' || (isObject(entry) && typeof entry.from === 'string' && typeof entry.to === 'string'),
      `${CONFIG_FILE}: pages.include must hold paths or {from, to}`
    );
  }
  return config;
}
