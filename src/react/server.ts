/**
 * `prosebook/react/server`: the catalog in React Server Components, which can't use context. Apart
 * from `prosebook/react`, whose module makes a context as it loads, which the server build refuses.
 */
import { cache, type ReactNode } from 'react';

import { bindCopy } from '#src/runtime/bind.ts';
import { createCopy, type Catalog, type Copy, type CopyOptions } from '#src/runtime/copy.ts';
import type { MessageShapes, RichKey, RichParam } from '#src/runtime/types.ts';

import { tag, whole } from './nodes.tsx';

/** A copy for server components: `rich` returns a node, each element in it keyed, as `useCopy()`'s does. */
export interface ServerCopy<M extends MessageShapes, L extends string> extends Omit<Copy<M, L>, 'rich'> {
  rich<K extends RichKey<M>>(this: void, key: K, ...values: RichParam<M[K], ReactNode>): ReactNode;
}

/** What a request asks for: a locale, or the locales it prefers, most preferred first. */
type Asked<L extends string> = L | (string & {}) | readonly string[];

type Options<L extends string> = Omit<CopyOptions<L>, 'locale'>;

/**
 * A reader of one copy per request, ready to use: `locale` is asked once per request, and every
 * server component rendering in it gets the same copy, in the locale negotiated from the answer.
 * React's `cache` keeps it per request, so one request's locale never reaches another's.
 *
 * ```ts
 * export const serverCopy = createServerCopy(catalog, async () => {
 *   const picked = (await cookies()).get('locale')?.value;
 *   const asked = acceptedLocales((await headers()).get('accept-language'));
 *   return picked === undefined ? asked : [picked, ...asked];
 * });
 * const { t, rich, locale } = await serverCopy();
 * ```
 *
 * `options` may be a function too, asked once per request, for what differs between readers: the
 * `timeZone` a reader's cookie holds, say.
 */
export function createServerCopy<M extends MessageShapes, L extends string>(
  catalog: Catalog<M, L>,
  locale: () => Asked<L> | Promise<Asked<L>>,
  options: Options<L> | (() => Options<L> | Promise<Options<L>>) = {},
): () => Promise<ServerCopy<M, L>> {
  return cache(async () => {
    const given = typeof options === 'function' ? await options() : options;
    const copy = createCopy(catalog, { ...given, locale: await locale() });
    await copy.ready;
    return bindCopy<ReactNode, ReactNode>(copy, {}, { tag, whole }) as unknown as ServerCopy<M, L>;
  });
}
