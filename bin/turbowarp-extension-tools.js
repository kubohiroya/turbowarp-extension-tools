#!/usr/bin/env node
import process from 'node:process';
import {buildReadme, buildSamples, buildStartupFlagsVariant, checkRepository, preparePages} from '../src/index.js';

const USAGE = `Usage: turbowarp-extension-tools <command>

  samples build     Build samples/*.sb3, and the startup-flags build if the sample needs one
  samples check     Fail if a committed sample differs from its sources
  samples variant   Build only dist/*.startup-flags.js
  readme build      Write the generated block reference
  readme check      Fail if the block reference is out of date
  repo check        Fail if package.json, the READMEs, LICENSE or the npm package breaks repo-policy.json
  pages             Collect the GitHub Pages artifact in _site/

Run it in the repository of the extension. Settings: extension-tools.json (optional).
`;

const root = process.cwd();
const log = (/** @type {string} */ message) => { process.stdout.write(`${message}\n`); };
/** @type {Record<string, () => Promise<unknown>>} */
const commands = {
  'samples build': () => buildSamples(root, {log}),
  'samples check': () => buildSamples(root, {check: true, log}),
  'samples variant': () => buildStartupFlagsVariant(root),
  'readme build': () => buildReadme(root, {log}),
  'readme check': () => buildReadme(root, {check: true, log}),
  'repo check': () => checkRepository(root, {log}),
  pages: () => preparePages(root, {log})
};

const name = process.argv.slice(2).join(' ');
if (name === '--help' || name === '-h') {
  process.stdout.write(USAGE);
} else if (!Object.hasOwn(commands, name)) {
  process.stderr.write(USAGE);
  process.exitCode = 2;
} else {
  try {
    await commands[name]?.();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  }
}
