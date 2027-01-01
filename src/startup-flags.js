import assert from 'node:assert/strict';

const HEADER = /^\s*(?:(?:\/\/[^\n]*(?:\n|$))|(?:\/\*[\s\S]*?\*\/)\s*)*/;

/**
 * @typedef {{id: string, bundle: string, unsandboxed?: boolean, startupFlags?: Record<string, unknown>}} Declared
 */

/**
 * Enable startup-only flags for a sample while preserving the host's original values.
 * A flag is a boolean (`NAME`), or a set of booleans (`__NAME__`).
 * @param {string} bundle
 * @param {Record<string, unknown>} flags
 */
export function withStartupFlags(bundle, flags) {
  for (const [key, value] of Object.entries(flags)) {
    if (typeof value === 'boolean') {
      assert.match(key, /^[A-Z][A-Z0-9_]+$/);
    } else {
      assert.match(key, /^__[A-Z][A-Z0-9_]+__$/);
      assert.ok(value && typeof value === 'object' && !Array.isArray(value), `${key} must be a boolean or a set of booleans`);
      assert.ok(Object.values(value).every(flag => typeof flag === 'boolean'), `${key} must hold booleans`);
    }
  }
  return `(() => { const flags = ${JSON.stringify(flags)};
const previous = Object.keys(flags).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
try {
  for (const [key, value] of Object.entries(flags)) Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
${bundle}
} finally {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
}
})();`;
}

/**
 * Keep declarative metadata visible before any sample-specific executable wrapper.
 * @param {string} bundle
 * @param {{id: string, unsandboxed?: boolean}} extension
 */
export function withSecurityMetadata(bundle, extension, code = bundle) {
  assert.equal(typeof extension.unsandboxed, 'boolean', 'Declare the sandbox requirement explicitly');
  const header = bundle.slice(0, 16384).match(HEADER)?.[0] ?? '';
  const fields = [...header.matchAll(/^\/\/\s*([^:\r\n]+):\s*([^\r\n]*)/gm)]
    .map(match => ({name: String(match[1]).trim().toLowerCase(), value: String(match[2]).trim()}));
  const field = (/** @type {string} */ name) => fields.find(entry => entry.name === name)?.value;
  assert.equal(field('id'), extension.id, 'Leading bundle ID must match the manifest');
  assert.ok(field('name'), 'Bundle must declare its name before executable code');
  const requirement = extension.unsandboxed ? 'required' : 'not-needed';
  for (const {name, value} of fields) {
    if (name === 'unsandboxed') assert.equal(value.toLowerCase(), requirement, 'Conflicting sandbox declaration');
  }
  const metadata = header.replace(/^\/\/\s*Unsandboxed:[^\n]*(?:\n|$)/gim, '').trimEnd();
  return `${metadata}\n// Unsandboxed: ${requirement}\n\n${code}`;
}

/**
 * The extension build with the sample's startup flags, shipped beside the plain build and embedded as is.
 * @param {{bundle: string}} extension
 */
export function startupFlagsVariantPath(extension) {
  return extension.bundle.replace(/\.js$/, '.startup-flags.js');
}

/**
 * @param {string} bundle
 * @param {Declared} extension
 */
export function startupFlagsVariant(bundle, extension) {
  return withSecurityMetadata(bundle, extension, withStartupFlags(bundle, extension.startupFlags ?? {}));
}
