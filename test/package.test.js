import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';

// npm compares this URL with the provenance of a release, and refuses to publish without it.
test('package.json names the repository that publishes the package', async () => {
  const {repository} = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(repository, {
    type: 'git',
    url: 'git+https://github.com/kubohiroya/turbowarp-extension-tools.git'
  });
});
