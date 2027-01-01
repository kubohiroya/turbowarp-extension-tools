import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {withSecurityMetadata, withStartupFlags} from '../src/index.js';

test('startup flags are visible while the bundle loads, and the host is restored', () => {
  const host = {SAMPLE_MVP: false};
  runInNewContext(withStartupFlags('globalThis.captured = SAMPLE_MVP;', {SAMPLE_MVP: true}), host);
  assert.deepEqual(host, {SAMPLE_MVP: false, captured: true});
  const empty = {};
  runInNewContext(withStartupFlags('', {SAMPLE_MVP: true}), empty);
  assert.equal(Object.hasOwn(empty, 'SAMPLE_MVP'), false);
});

test('the host is restored when the bundle throws', () => {
  const key = '__DEMO_FLAGS__';
  const host = {};
  Object.defineProperty(host, key, {value: {camera: false}, configurable: true, enumerable: false});
  const before = Object.getOwnPropertyDescriptor(host, key);
  assert.throws(() => runInNewContext(withStartupFlags('throw new Error("initialization");', {[key]: {camera: true}}), host), /initialization/);
  assert.deepEqual(Object.getOwnPropertyDescriptor(host, key), before);
});

test('flags other than booleans are rejected', () => {
  for (const flags of [{lower: true}, {DEMO: 1}, {__DEMO__: true}, {__DEMO__: {a: 1}}, {__DEMO__: []}, {DEMO: {a: true}}]) {
    assert.throws(() => withStartupFlags('', flags), {name: 'AssertionError'}, JSON.stringify(flags));
  }
});

test('security metadata precedes the wrapper and keeps the metadata of the bundle', () => {
  const lines = ['// Name: Sample', '// ID: sample', '// By: Example author', '// License: MPL-2.0'];
  const source = `${lines.join('\n')}\n\nthrow new Error("not executed");`;
  const wrapped = `(() => {\n${source}\n})();`;
  const generated = withSecurityMetadata(source, {id: 'sample', unsandboxed: true}, wrapped);
  assert.equal(generated, `${lines.join('\n')}\n// Unsandboxed: required\n\n${wrapped}`);
  assert.throws(() => withSecurityMetadata(source, {id: 'other', unsandboxed: true}), /bundle ID/);
  assert.throws(() => withSecurityMetadata(generated, {id: 'sample', unsandboxed: false}), /Conflicting sandbox/);
  assert.throws(() => withSecurityMetadata(`void 0;\n${source}`, {id: 'sample', unsandboxed: true}), /bundle ID/);
});
