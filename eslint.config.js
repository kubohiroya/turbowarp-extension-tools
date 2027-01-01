import js from '@eslint/js';

export default [
  js.configs.recommended,
  {languageOptions: {globals: {Buffer: 'readonly', URL: 'readonly', structuredClone: 'readonly'}}}
];
