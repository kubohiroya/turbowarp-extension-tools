import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {inside, readConfig, readJSON} from './config.js';

const START = '<!-- BEGIN GENERATED BLOCKS -->';
const END = '<!-- END GENERATED BLOCKS -->';

/** @param {string} value */
const titleCase = value => value.charAt(0) + value.slice(1).toLowerCase();

/** @param {unknown} value */
const formatDefault = value => String(value)
  .replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll('`', '\\`').replaceAll('|', '\\|');

/** @param {any} block @param {import('./config.js').ReadmeConfig} options */
function renderBlock(block, options) {
  const rows = [['Type', titleCase(block.blockType)], ['Opcode', `\`${block.opcode}\``]];
  if (options.featureFlags && block.featureFlag) rows.push(['Feature flag', `\`${block.featureFlag}\``]);
  if (options.hiddenBlocks === 'label' && block.hideFromPalette) rows.push(['Palette', 'Hidden (legacy compatibility)']);
  for (const [name, argument] of Object.entries(block.arguments ?? {})) {
    const details = [titleCase(argument.type)];
    if (options.menus && argument.menu) details.push(`menu: \`${argument.menu}\``);
    if (argument.defaultValue !== undefined) details.push(`default: \`${formatDefault(argument.defaultValue)}\``);
    rows.push([`\`${name}\``, details.join(', ')]);
  }
  const table = ['| Property | Value |', '|---|---|', ...rows.map(([name, value]) => `| ${name} | ${value} |`)];
  const title = [block.text, block.secondText].flat().filter(Boolean).join(' / ').replaceAll('\n', ' / ');
  return [
    `### \`${title}\``, '', block.description, '',
    ...options.collapse ? ['<details>', '<summary>Block metadata</summary>', '', ...table, '', '</details>'] : table
  ].join('\n');
}

/**
 * Write, or check, the block reference between the markers of each file.
 * @param {string} root
 * @param {{check?: boolean, log?: (message: string) => void}} [options]
 */
export async function buildReadme(root, {check = false, log = () => {}} = {}) {
  const {readme: options} = await readConfig(root);
  const {blocks} = await readJSON(path.join(root, 'src/block-definitions.json'));
  const generated = blocks
    .filter((/** @type {any} */ block) => options.hiddenBlocks !== 'omit' || !block.hideFromPalette)
    .map((/** @type {any} */ block) => renderBlock(block, options)).join('\n\n');
  const stale = [];
  for (const file of options.files) {
    const url = inside(root, file);
    const before = await readFile(url, 'utf8');
    const start = before.indexOf(START);
    const end = before.indexOf(END);
    assert.ok(start >= 0 && end > start, `${file} does not contain the generated block markers.`);
    const after = `${before.slice(0, start)}${START}\n\n${generated}\n\n${before.slice(end)}`;
    if (!check) await writeFile(url, after);
    else if (after !== before) stale.push(file);
    else log(`Verified ${file}`);
  }
  assert.ok(stale.length === 0, `Generated block reference is out of date: ${stale.join(', ')}. Run the docs script.`);
}
