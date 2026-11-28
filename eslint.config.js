// @ts-check
// Lint rules that enforce docs/03-technical-architecture.md section 3 (import
// boundaries) and section 4.1 (simulation determinism). Changing these rules
// is a design change: see docs/08-workflow.md "Changing the plan".
import tseslint from 'typescript-eslint';

const SIM_FILES = ['src/sim/**/*.ts'];
const SIM_TEST_FILES = ['src/sim/**/*.test.ts', 'src/sim/**/*.bench.ts'];

/** Path segments that name a layer other than sim. */
const NON_SIM_LAYERS = '(render|ui|input|app|bench)';

/**
 * src/sim imports only from src/sim and src/data (docs/03 section 3): no bare
 * package or Node built-in specifiers, and no relative path through another layer.
 */
const SIM_IMPORT_RULE = {
  patterns: [
    {
      regex: '^[^.]',
      message:
        'src/sim imports only from src/sim and src/data: no packages, no Node built-ins, no absolute paths.',
    },
    {
      regex: `(^|/)${NON_SIM_LAYERS}(/|$)`,
      message: 'src/sim must not import render, ui, input, app or bench.',
    },
  ],
};

/** The only parts of sim that render, input and ui may import. */
const SIM_CONTRACT_PATTERN = {
  // Matches an import of sim or sim/<anything> except exactly sim/commands or sim/snapshot.
  regex: '(^|/)sim(/(?!(commands|snapshot)(\\.ts)?$).*)?$',
  message:
    'render, input and ui may import only sim/commands and sim/snapshot (the type contracts).',
};

/** Same boundaries for dynamic import(). A non-literal source cannot be checked, so it is banned. */
const SIM_CONTRACT_REGEX_SOURCE = '(^|\\x2f)sim(\\x2f(?!(commands|snapshot)(\\.ts)?$).*)?$';
const NON_SIM_DYNAMIC_IMPORT_BANS = [
  {
    selector: `ImportExpression[source.value=/${SIM_CONTRACT_REGEX_SOURCE}/]`,
    message:
      'render, input and ui may import only sim/commands and sim/snapshot (the type contracts).',
  },
  {
    selector: "ImportExpression:not([source.type='Literal'])",
    message: 'Dynamic import() needs a string literal so boundaries can be checked.',
  },
];
const SIM_DYNAMIC_IMPORT_BAN = {
  selector: 'ImportExpression',
  message: 'No dynamic import() in src/sim: it is async and bypasses the import boundaries.',
};

const NON_SIM_BANNED_IMPORTS = {
  patterns: [
    SIM_CONTRACT_PATTERN,
    { group: ['**/app', '**/app/**'], message: 'app is the wiring layer; nothing imports it.' },
  ],
};

const FORBIDDEN_MATH = [
  'random',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'atan2',
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
  'pow',
  'exp',
  'expm1',
  'log',
  'log1p',
  'log2',
  'log10',
  'cbrt',
  'hypot',
].map((property) => ({
  object: 'Math',
  property,
  message: `Math.${property} is forbidden in src/sim: not bit-identical across devices. Use sim/core/fixed.ts or sim/core/rng.ts.`,
}));

const SIM_ORDERING_AND_TIME = [
  { object: 'Date', property: 'now', message: 'No wall-clock time in src/sim.' },
  { object: 'performance', property: 'now', message: 'No wall-clock time in src/sim.' },
  {
    object: 'Object',
    property: 'keys',
    message: 'Iteration order must be defined: iterate by ascending entity id.',
  },
  {
    object: 'Object',
    property: 'values',
    message: 'Iteration order must be defined: iterate by ascending entity id.',
  },
  {
    object: 'Object',
    property: 'entries',
    message: 'Iteration order must be defined: iterate by ascending entity id.',
  },
];

const SIM_GLOBAL_BANS = [
  ['Date', 'No wall-clock time in src/sim.'],
  ['performance', 'No wall-clock time in src/sim (the profiler wrapper is the only exception).'],
  ['setTimeout', 'No async or timers in src/sim.'],
  ['setInterval', 'No async or timers in src/sim.'],
  ['requestAnimationFrame', 'No async or timers in src/sim.'],
  ['queueMicrotask', 'No async in src/sim.'],
  ['Promise', 'No async in src/sim.'],
  ['fetch', 'No I/O in src/sim.'],
  ['window', 'src/sim must not touch the DOM.'],
  ['document', 'src/sim must not touch the DOM.'],
  ['navigator', 'src/sim must not touch the DOM.'],
  ['localStorage', 'src/sim must not touch the DOM.'],
  ['Float32Array', 'No floats in sim state: use integer typed arrays.'],
  ['Float64Array', 'No floats in sim state: use integer typed arrays.'],
  ['globalThis', 'Reach no globals through globalThis in src/sim (only worker.ts may).'],
  ['self', 'Reach no globals through self in src/sim (only worker.ts may).'],
].map(([name, message]) => ({ name: /** @type {string} */ (name), message }));

const SIM_SYNTAX_BANS = [
  {
    selector: "BinaryExpression[operator='**']",
    message: '`**` is Math.pow and is forbidden in src/sim. Use integer multiplication.',
  },
  {
    selector: "AssignmentExpression[operator='**=']",
    message: '`**=` is Math.pow and is forbidden in src/sim. Use integer multiplication.',
  },
  {
    selector: 'ForInStatement',
    message: 'for...in has no defined order. Iterate by ascending index.',
  },
  {
    selector: 'AwaitExpression',
    message: 'No async in src/sim.',
  },
  {
    selector: ':function[async=true]',
    message: 'No async in src/sim.',
  },
  SIM_DYNAMIC_IMPORT_BAN,
];

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'playwright-report/**'] },

  ...tseslint.configs.recommended,

  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    },
  },

  // Import boundaries.
  {
    files: ['src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', SIM_IMPORT_RULE],
      // Determinism block below replaces this with the full list for non-test files.
      'no-restricted-syntax': ['error', SIM_DYNAMIC_IMPORT_BAN],
    },
  },
  {
    // Sim tests and benches may also import the test runner.
    files: SIM_TEST_FILES,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!vitest$)[^.]',
              message:
                'src/sim tests import only from src/sim, src/data and vitest: no other packages.',
            },
            SIM_IMPORT_RULE.patterns[1],
          ],
        },
      ],
    },
  },
  {
    files: ['src/render/**/*.ts', 'src/input/**/*.ts', 'src/ui/**/*.ts', 'src/ui/**/*.tsx'],
    rules: {
      'no-restricted-imports': ['error', NON_SIM_BANNED_IMPORTS],
      'no-restricted-syntax': ['error', ...NON_SIM_DYNAMIC_IMPORT_BANS],
    },
  },
  {
    // data imports only types from other layers; value imports stay inside data.
    files: ['src/data/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ImportExpression',
          message: 'No dynamic import() in src/data: data has no logic and imports only types.',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!vitest$)[^.]',
              allowTypeImports: true,
              message:
                'src/data imports nothing but types: no packages (data tests may import vitest). Data has no logic.',
            },
            {
              regex: `(^|/)(sim|${NON_SIM_LAYERS.slice(1)}(/|$)`,
              allowTypeImports: true,
              message:
                'src/data imports nothing but types: no runtime imports from other layers. Data has no logic.',
            },
          ],
        },
      ],
    },
  },

  // Determinism: everything under src/sim except tests and benches.
  {
    files: SIM_FILES,
    ignores: SIM_TEST_FILES,
    rules: {
      'no-restricted-globals': ['error', ...SIM_GLOBAL_BANS],
      'no-restricted-properties': ['error', ...FORBIDDEN_MATH, ...SIM_ORDERING_AND_TIME],
      'no-restricted-syntax': ['error', ...SIM_SYNTAX_BANS],
    },
  },

  // worker.ts is the message loop: it alone may use `self`.
  {
    files: ['src/sim/worker.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...SIM_GLOBAL_BANS.filter((g) => g.name !== 'self' && g.name !== 'globalThis'),
      ],
    },
  },
);
