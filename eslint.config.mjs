// npm run lint: faults that the type check does not see, above all in the modules of the interface: a name that does not exist or is there
// twice, a variable or an import that nobody uses, a comparison with itself. Nothing about the form of the code.
// eslint-suppressions.json (where it is) has what was there when this came: a new one fails, and an old one that is gone has to leave it
// (npx eslint . --prune-suppressions). This file is the same in every app (npm run common).
import js from '@eslint/js';
import globals from 'globals';

/** Names that a page has by itself, and that are nearly always a variable somebody forgot: with window. before it they are meant. */
const FORGOTTEN = ['blur', 'close', 'closed', 'event', 'external', 'find', 'focus', 'frames', 'length', 'menubar', 'name', 'open', 'opener', 'origin', 'parent', 'print', 'scroll', 'status', 'stop', 'toolbar', 'top'];

export default [
  { ignores: ['**/vendor/', '**/dist/', '**/out/', '**/.cache/', '**/test-results/', '**/playwright-report/'] },
  js.configs.recommended,
  {
    languageOptions: { sourceType: 'module', globals: { ...globals.browser, ...globals.node, ...globals.serviceworker, ...Object.fromEntries(FORGOTTEN.map((n) => [n, 'off'])) } },
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
      'no-constructor-return': 'error', 'no-eval': 'error', 'no-implied-eval': 'error', 'no-self-compare': 'error', 'no-template-curly-in-string': 'error',
      // matters of form, or a first value to be safe
      'no-control-regex': 'off', 'no-regex-spaces': 'off', 'no-useless-assignment': 'off', 'no-useless-escape': 'off', 'preserve-caught-error': 'off',
    },
  },
];
