import {cp, mkdir, rm} from 'node:fs/promises';
import path from 'node:path';
import {inside, optional, readConfig} from './config.js';
import {buildSamples, readManifest} from './samples.js';

/**
 * Collect the GitHub Pages artifact in _site/: the site, the build, and each sample as a download.
 * @param {string} root
 * @param {{log?: (message: string) => void}} [options]
 */
export async function preparePages(root, {log = () => {}} = {}) {
  const {pages} = await readConfig(root);
  const output = path.join(root, '_site');
  const manifest = await optional(readManifest(root));
  if (manifest) await buildSamples(root, {check: true, log});
  await rm(output, {recursive: true, force: true});
  await cp(inside(root, pages.source), output, {recursive: true});
  await cp(path.join(root, 'dist'), path.join(output, 'dist'), {recursive: true});
  const files = [
    ...manifest?.samples.map(({name}) => `samples/${name}.sb3`) ?? [],
    ...manifest?.assets?.map(asset => asset.path) ?? [],
    ...manifest?.publicAssets ?? [],
    ...pages.include
  ].map(entry => typeof entry === 'string' ? {from: entry, to: entry} : entry);
  for (const {from, to} of files) {
    const target = inside(output, to);
    await mkdir(path.dirname(target), {recursive: true});
    await cp(inside(root, from), target, {recursive: true});
  }
  log('GitHub Pages artifact: _site/');
}
