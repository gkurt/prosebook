// scripts/setup-matrix.mts: what a new user does, against real starters and a real install.
//
// `bun run setup-matrix [--only <starter>:<pm>,…] [--all] [--keep] [--dir <folder>]`. Builds prosebook and packs it
// as npm would publish it, then for each pair scaffolds the starter in a folder outside the repo, so nothing above it
// is found, installs the tarball with the package manager, runs `prosebook init` (which installs deictic in the same
// run and adds the integration to the bundler's config), extracts the starter's own JSX, adds an entry the app reads,
// and runs generate, check, the starter's typecheck and its production build, then looks for the entry's text in what
// the build wrote. `--only` takes a starter, a `:pm` or a pair, any of them outside the default matrix; `--all` runs
// every pair. Each step prints a line with its time; a failure prints the command, its output and the pair, and the
// script goes on to the next pair, failing at the end.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

type Pm = 'npm' | 'pnpm' | 'yarn' | 'bun';
const PMS: Pm[] = ['npm', 'pnpm', 'yarn', 'bun'];

interface Starter {
  /** The command that scaffolds the starter into `dir`, run in its parent folder, installing nothing. */
  scaffold: (dir: string, pm: Pm) => string;
  /** The bundler config init should add the integration to. */
  config: string;
  /** Dev dependencies the typecheck needs that the starter doesn't install. */
  devDeps?: string[];
  /** The files `prosebook extract --write` rewrites, where the framework's text is JSX. */
  extract?: string[];
  /** Wires the copy into the app, reading `app.matrix`; runs after init, before extract. */
  wire: (dir: string) => void;
  /** A package.json script, or a command run through the package manager's exec. */
  typecheck: { script: string } | { bin: string };
  /** Where the build writes, and the file the entry's text should be in, else any file under `out`. */
  out: string;
  html?: string;
}

const ENTRY = 'The catalog reached the app.';
const ENTRY_YAML = `
app.matrix:
  kind: state
  surface: status
  context: A line at the top of the page, showing the catalog reached the app.
  en: ${ENTRY}
`;

const vite = (template: string) => (dir: string) =>
  `npx --yes create-vite@latest ${dir} --template ${template} --no-interactive --no-immediate`;

const STARTERS: Record<string, Starter> = {
  'vite-react': {
    scaffold: vite('react-ts'),
    config: 'vite.config.ts',
    extract: ['src/App.tsx'],
    wire: (dir) =>
      edit(dir, 'src/main.tsx', (code) =>
        afterImports(
          code,
          "import { createCopy, preferredLocales } from 'prosebook';\nimport { CopyProvider } from 'prosebook/react';\nimport { catalog } from './copy/index';\n\nconst copy = createCopy(catalog, { locale: preferredLocales() });",
        ).replace('<App />', "<CopyProvider copy={copy}>\n      <p>{copy.t('app.matrix')}</p>\n      <App />\n    </CopyProvider>"),
      ),
    typecheck: { bin: 'tsc -b' },
    out: 'dist',
  },
  'vite-vue': {
    scaffold: vite('vue-ts'),
    config: 'vite.config.ts',
    wire: (dir) => {
      edit(dir, 'src/main.ts', (code) =>
        afterImports(
          code,
          "import { createCopy, preferredLocales } from 'prosebook';\nimport { copyPlugin } from 'prosebook/vue';\nimport { catalog } from './copy/index';",
        ).replace('createApp(App)', 'createApp(App).use(copyPlugin(createCopy(catalog, { locale: preferredLocales() })))'),
      );
      edit(dir, 'src/App.vue', (code) =>
        code
          .replace(
            '<script setup lang="ts">\n',
            '<script setup lang="ts">\nimport { useCopy } from \'prosebook/vue\';\n\nconst { t } = useCopy();\n',
          )
          .replace('<template>\n', "<template>\n  <p>{{ t('app.matrix') }}</p>\n"),
      );
    },
    typecheck: { bin: 'vue-tsc -b' },
    out: 'dist',
  },
  'vite-svelte': {
    scaffold: vite('svelte-ts'),
    config: 'vite.config.ts',
    wire: (dir) => edit(dir, 'src/App.svelte', (code) => svelteReads(code, './copy/index')),
    typecheck: { script: 'check' },
    out: 'dist',
  },
  next: {
    scaffold: (dir, pm) => `npx --yes create-next-app@latest ${dir} --yes --ts --app --src-dir --skip-install --disable-git --use-${pm}`,
    config: 'next.config.ts',
    extract: ['src/app/page.tsx'],
    wire: (dir) => {
      // The server components' reader, before extract, which reads `t` from the app's own `createServerCopy`.
      write(
        dir,
        'src/server-copy.ts',
        "import { createServerCopy } from 'prosebook/react/server';\n\nimport { catalog } from './copy/index';\n\nexport const serverCopy = createServerCopy(catalog, () => ['en']);\n",
      );
      write(
        dir,
        'src/app/matrix.tsx',
        "import { serverCopy } from '../server-copy';\n\nexport async function Matrix() {\n  const { t } = await serverCopy();\n  return <p>{t('app.matrix')}</p>;\n}\n",
      );
      edit(dir, 'src/app/layout.tsx', (code) =>
        afterImports(code, "import { Matrix } from './matrix';").replace('{children}', '<Matrix />\n        {children}'),
      );
    },
    typecheck: { bin: 'tsc --noEmit' },
    out: '.next',
    html: '.next/server/app/index.html',
  },
  sveltekit: {
    scaffold: (dir, pm) =>
      `npx --yes sv@latest create ${dir} --template minimal --types ts --no-add-ons --no-install --package-manager ${pm}`,
    config: 'vite.config.ts',
    wire: (dir) => {
      edit(dir, 'src/routes/+page.svelte', (code) => svelteReads(code, '../copy/index'));
      // Prerendered, so the build writes the page's HTML.
      write(dir, 'src/routes/+page.ts', 'export const prerender = true;\n');
    },
    typecheck: { script: 'check' },
    out: '.svelte-kit/output',
    html: '.svelte-kit/output/prerendered/pages/index.html',
  },
  astro: {
    scaffold: (dir) => `npx --yes create-astro@latest ${dir} --template minimal --no-install --no-git --yes --skip-houston --no-ai`,
    config: 'astro.config.mjs',
    // astro check refuses TypeScript 7, and says to install 6.
    devDeps: ['@astrojs/check', 'typescript@6'],
    wire: (dir) =>
      edit(dir, 'src/pages/index.astro', (code) =>
        code
          .replace(
            /^---\n/,
            "---\nimport { createCopy } from 'prosebook';\nimport { catalog } from '../copy/index';\n\nconst copy = createCopy(catalog);\n",
          )
          .replace(/<body>\n/, `<body>\n\t\t<p>{copy.t('app.matrix')}</p>\n`),
      ),
    typecheck: { bin: 'astro check' },
    out: 'dist',
    html: 'dist/index.html',
  },
};

/**
 * The pairs run by default: each starter at least once, each package manager at least twice. Widen it by adding a pair;
 * `--all` runs the whole cross product.
 */
const MATRIX = ['vite-react:npm', 'vite-vue:pnpm', 'vite-svelte:yarn', 'next:bun', 'next:npm', 'sveltekit:pnpm', 'astro:yarn', 'astro:bun'];

/** A svelte component's script given the copy, set for what it renders, and the entry read at its top. */
function svelteReads(code: string, index: string): string {
  const imports = [
    "import { createCopy } from 'prosebook';",
    "import { setCopy } from 'prosebook/svelte';",
    `import { catalog } from '${index}';`,
    '',
    'const copy = setCopy(createCopy(catalog));',
  ].join('\n  ');
  const read = "<p>{copy.t('app.matrix')}</p>";
  const open = /<script[^>]*>\n/;
  if (!open.test(code)) return `<script lang="ts">\n  ${imports}\n</script>\n\n${read}\n${code}`;
  return code.replace(open, (tag) => `${tag}  ${imports}\n`).replace('</script>\n', `</script>\n\n${read}\n`);
}

function afterImports(code: string, added: string): string {
  const lines = code.split('\n');
  let last = -1;
  for (const [i, line] of lines.entries()) if (/^import\b/.test(line)) last = i;
  lines.splice(last + 1, 0, ...`${last === -1 ? '' : '\n'}${added}`.split('\n'));
  return lines.join('\n');
}

function edit(dir: string, file: string, change: (code: string) => string): void {
  const path = join(dir, file);
  const code = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
  const changed = change(code);
  if (changed === code) throw new Error(`${file} didn't change: the starter's file isn't as the script expects`);
  writeFileSync(path, changed);
}

function write(dir: string, file: string, text: string): void {
  mkdirSync(join(dir, file, '..'), { recursive: true });
  writeFileSync(join(dir, file), text);
}

/** A package manager's commands. */
const exec = (pm: Pm, bin: string) => ({ npm: `npx ${bin}`, pnpm: `pnpm exec ${bin}`, yarn: `yarn ${bin}`, bun: `bunx ${bin}` })[pm];
const runScript = (pm: Pm, script: string) => `${pm} run ${script}`;
const add = (pm: Pm, specs: string[], dev = false) =>
  ({
    npm: `npm install${dev ? ' -D' : ''}`,
    pnpm: `pnpm add${dev ? ' -D' : ''}`,
    yarn: `yarn add${dev ? ' -D' : ''}`,
    bun: `bun add${dev ? ' -d' : ''}`,
  })[pm] + specs.map((s) => ` "${s}"`).join('');

class StepError extends Error {
  constructor(
    readonly command: string,
    readonly output: string,
    why: string,
  ) {
    super(why);
  }
}

/** The environment a user's shell has: none of the npm_* variables `bun run` sets, which steer npm and init. */
const ENV = Object.fromEntries(
  Object.entries({ ...process.env, NEXT_TELEMETRY_DISABLED: '1', ASTRO_TELEMETRY_DISABLED: '1' }).filter(
    ([k]) => !/^npm_/i.test(k) && k !== 'NODE_ENV' && k !== 'INIT_CWD',
  ),
);

function sh(command: string, cwd: string, timeout = 15 * 60_000): string {
  const result = spawnSync(command, { cwd, shell: true, env: ENV, encoding: 'utf8', timeout, maxBuffer: 256 * 1024 * 1024 });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (result.error !== undefined) throw new StepError(command, output, result.error.message);
  if (result.status !== 0) throw new StepError(command, output, `exited with ${result.status}`);
  return output;
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'cache' ? [] : filesUnder(path);
    return /\.(html|m?js|json|rsc|body)$/.test(e.name) && statSync(path).size < 8 * 1024 * 1024 ? [path] : [];
  });
}

// What to run.
const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const all = PMS.flatMap((pm) => Object.keys(STARTERS).map((s) => `${s}:${pm}`));
const only = option('--only')?.split(',');
/** `vite-vue`, `:pnpm` or `vite-vue:pnpm`. */
const named = (pair: string, o: string) => pair === o || pair.startsWith(`${o}:`) || (o.startsWith(':') && pair.endsWith(o));
const pairs = only ? all.filter((pair) => only.some((o) => named(pair, o))) : args.includes('--all') ? all : MATRIX;
if (pairs.length === 0) throw new Error(`--only names no pair: starters ${Object.keys(STARTERS).join(', ')}; managers ${PMS.join(', ')}`);

const repo = join(import.meta.dirname, '..');
const work = option('--dir') ?? join(tmpdir(), `prosebook-setup-${Date.now().toString(36)}`);
mkdirSync(work, { recursive: true });

const seconds = (start: number) => `${((performance.now() - start) / 1000).toFixed(1)}s`.padStart(7);

console.log(`setup matrix in ${work}: ${pairs.join(', ')}`);
let start = performance.now();
sh('bun run build', repo);
const packed = sh(`npm pack --ignore-scripts --pack-destination "${work}"`, repo)
  .split(/\s+/)
  .findLast((w) => w.endsWith('.tgz'))!;
// Named for this run: Yarn 1 keeps a `file:` tarball by its path, and would install the one packed there before.
const tarball = join(work, packed.replace('.tgz', `-${Date.now().toString(36)}.tgz`)).replaceAll('\\', '/');
renameSync(join(work, packed), tarball);
console.log(`${seconds(start)}  packed ${packed}`);

const results: { pair: string; failed?: string; time: string }[] = [];
for (const pair of pairs) {
  const [name, pm] = pair.split(':') as [string, Pm];
  const starter = STARTERS[name];
  const folder = `${name}-${pm}`;
  const dir = join(work, folder);
  rmSync(dir, { recursive: true, force: true });
  const began = performance.now();
  console.log(`\n${pair}`);
  const step = (what: string, run: () => void) => {
    start = performance.now();
    run();
    console.log(`${seconds(start)}  ${what}`);
  };
  try {
    step('scaffold', () => sh(starter.scaffold(folder, pm), work));
    step('install the tarball', () => {
      sh(add(pm, [pm === 'yarn' ? `file:${tarball}` : tarball]), dir);
      if (starter.devDeps) sh(add(pm, starter.devDeps, true), dir);
    });
    step('init, installing deictic', () => {
      const command = exec(pm, 'prosebook init');
      const said = sh(command, dir);
      const config = readFileSync(join(dir, starter.config), 'utf8');
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, Record<string, string>>;
      if (/yourself|failed/.test(said)) throw new StepError(command, said, `init didn't add the integration to ${starter.config}`);
      if (!/['"]prosebook\//.test(config)) throw new StepError(command, `${said}\n${config}`, `${starter.config} doesn't import prosebook`);
      if (manifest.devDependencies?.deictic === undefined) throw new StepError(command, said, "deictic isn't in devDependencies");
    });
    step('wire the copy, and an entry it reads', () => {
      starter.wire(dir);
      writeFileSync(join(dir, 'copy/catalog/app.yaml'), readFileSync(join(dir, 'copy/catalog/app.yaml'), 'utf8') + ENTRY_YAML);
    });
    if (starter.extract) {
      step('extract --write', () => {
        const command = exec(pm, `prosebook extract --write ${starter.extract!.join(' ')}`);
        const said = sh(command, dir);
        if (!said.includes('prosebook: extracted')) throw new StepError(command, said, 'extract moved nothing');
      });
    }
    step('generate', () => sh(exec(pm, 'prosebook generate'), dir));
    step('check', () => sh(exec(pm, 'prosebook check'), dir));
    // Built first: Next writes the types its starter names (LayoutProps) as it builds.
    step('build', () => sh(runScript(pm, 'build'), dir));
    step('typecheck', () =>
      sh('script' in starter.typecheck ? runScript(pm, starter.typecheck.script) : exec(pm, starter.typecheck.bin), dir),
    );
    step('the entry in the build', () => {
      const files = starter.html ? [join(dir, starter.html)] : filesUnder(join(dir, starter.out));
      if (!files.some((f) => existsSync(f) && readFileSync(f, 'utf8').includes(ENTRY)))
        throw new StepError('', '', `"${ENTRY}" is in no file of ${starter.html ?? starter.out}`);
    });
    results.push({ pair, time: seconds(began) });
  } catch (e) {
    const failed = e instanceof Error ? e.message : String(e);
    results.push({ pair, failed, time: seconds(began) });
    console.log(`  FAILED ${pair}: ${failed}`);
    if (e instanceof StepError) {
      if (e.command) console.log(`  in ${relative(work, dir) || '.'}: ${e.command}`);
      console.log(
        e.output
          .trim()
          .split('\n')
          .slice(-60)
          .map((l) => `  | ${l}`)
          .join('\n'),
      );
    } else if (e instanceof Error && e.stack) {
      console.log(e.stack);
    }
  }
  if (!args.includes('--keep') && results.at(-1)?.failed === undefined) rmSync(dir, { recursive: true, force: true });
}

console.log('\n| pair | result | time |\n| --- | --- | --- |');
for (const r of results) console.log(`| ${r.pair} | ${r.failed === undefined ? 'pass' : `FAIL: ${r.failed}`} | ${r.time.trim()} |`);
process.exit(results.some((r) => r.failed !== undefined) ? 1 : 0);
