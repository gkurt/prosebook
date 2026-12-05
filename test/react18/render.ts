/**
 * `prosebook/react` rendered on React 18, which the repo installs as `react-18` and `react-dom-18` beside its own
 * React 19. Run by `react.test.tsx` in a process of its own, since every `react` here, the binding's and React DOM's,
 * must be React 18: in the test process React 19 is already loaded. No JSX in this file, as
 * its own imports are resolved before the plugin is set up.
 */
import { basename, dirname, join } from 'node:path';

import { plugin } from 'bun';
import type { renderToString as renderToString19 } from 'react-dom/server';

// Bun calls no runtime `onResolve` for a package, so React 19's entry files load React 18's in their place. React DOM 18
// takes its `react` peer from the repo's React 19 too, so it is redirected the same way. Filters match by `.`, as in
// the preload, where a character class with a slash in it doesn't match.
const react18 = dirname(Bun.resolveSync('react-18/package.json', import.meta.dir));
plugin({
  name: 'react 18',
  setup(build) {
    build.onLoad({ filter: /react@19[^@]*.node_modules.react.(index|jsx-runtime|jsx-dev-runtime)\.js$/ }, ({ path }) => ({
      // Read as a module: `module.exports` here would be dropped.
      contents: `export * from ${JSON.stringify(join(react18, basename(path)))};`,
      loader: 'js',
    }));
  },
});

const { createElement, version } = await import('react');
// React DOM 18 ships no types; its server API is React 19's.
const dom18: string = 'react-dom-18/server';
const { renderToString } = (await import(dom18)) as { renderToString: typeof renderToString19 };
const { CopyProvider, Text, useCopy, useLocale } = await import('prosebook/react');
const { copyOf } = await import('#test/fixture.ts');

const copy = copyOf({ en: { 'app.hi': 'Hello, {name}.', 'app.terms': 'Read the <link>terms</link>.' } });
function Greeting() {
  const { t } = useCopy();
  return createElement('p', { lang: useLocale() }, t('app.hi' as never, { name: 'Ada' }));
}
const tags = { link: (chunks: unknown) => createElement('a', { href: '/terms' }, chunks as string) };
const html = renderToString(
  createElement(CopyProvider, { copy, tags }, createElement(Greeting), createElement(Text, { id: 'app.terms' } as never)),
);
process.stdout.write(JSON.stringify({ version, html }));
