/**
 * prosebook's types, as published in `dist`, checked by the oldest TypeScript its peer range takes (the repo's
 * `typescript-5`), with `skipLibCheck` off, as an app compiling them would: each entry an app imports, and the
 * expectations of `test/types.test.ts`, every `@ts-expect-error` there still an error. Run after `bun run build`.
 *
 * Left out are the entries whose own imports need a newer TypeScript than 5.0 whatever prosebook says: Vite's,
 * Astro's, Bun's, the AI SDK's and the Vue, Svelte and Solid bindings, through those frameworks' types.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
// Under the package, so `prosebook` names itself through its exports, from `dist` without the dev condition.
const dir = join(root, 'test', '.tmp', 'oldest-typescript');
const ENTRIES = [
  '',
  'react',
  'react/server',
  'preact',
  'next',
  'webpack',
  'metro',
  'config',
  'tools',
  'test',
  'playground',
  'deictic',
  'deictic/client',
];

rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const imports = ENTRIES.map((entry, i) => `import type * as M${i} from 'prosebook${entry === '' ? '' : `/${entry}`}';`);
writeFileSync(join(dir, 'entries.ts'), `${imports.join('\n')}\nexport type All = [${ENTRIES.map((_, i) => `typeof M${i}`).join(', ')}];\n`);
// The test file's runner is Bun's, whose types need a newer TypeScript: the expectations are all this reads.
const RUNNER =
  'declare const expect: (value: unknown) => { toBe(expected: unknown): void }; declare const test: (name: string, run: () => void) => void;';
const types = readFileSync(join(root, 'test', 'types.test.ts'), 'utf8').replace("import { expect, test } from 'bun:test';", RUNNER);
if (!types.includes(RUNNER))
  throw new Error("test/types.test.ts no longer imports `{ expect, test }` from 'bun:test': say what this script puts in its place");
writeFileSync(join(dir, 'types.ts'), types);
const compilerOptions = {
  target: 'ES2022',
  lib: ['ES2022', 'DOM', 'DOM.Iterable'],
  module: 'ESNext',
  moduleResolution: 'bundler',
  jsx: 'react-jsx',
  strict: true,
  noEmit: true,
  skipLibCheck: false,
  types: [],
};
writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions, files: ['entries.ts', 'types.ts'] }, null, 2));

const tsc = join(root, 'node_modules', 'typescript-5', 'bin', 'tsc');
const version = (JSON.parse(readFileSync(join(root, 'node_modules', 'typescript-5', 'package.json'), 'utf8')) as { version: string })
  .version;
const run = Bun.spawnSync(['node', tsc, '-p', join(dir, 'tsconfig.json')], { cwd: dir });
const said = `${run.stdout.toString()}${run.stderr.toString()}`.trim();
if (run.exitCode !== 0) {
  console.error(said);
  console.error(`\nprosebook's types fail on TypeScript ${version}, the oldest its peer range takes: fix the types, or raise the range`);
  process.exit(1);
}
rmSync(dir, { recursive: true, force: true });
console.log(`prosebook's types check on TypeScript ${version}: ${ENTRIES.length} entries, and the type tests' expectations`);
