/**
 * What a rich read becomes in React, for `prosebook/react` and `prosebook/react/server` both: this module makes no
 * context, so a server component's module graph may hold it.
 */
import { Fragment, isValidElement, type ReactNode } from 'react';

/** A tag's renderer, given what it wraps, keyed. */
export const tag = (render: (chunks: never) => unknown, chunks: unknown[]) => render(keyed(chunks) as never);

/** A rich read's parts as one node. */
export const whole = (parts: unknown[]): ReactNode => <>{keyed(parts)}</>;

/** Text joined where it can be, and each element under its own key, so React never warns about a list. */
function keyed(parts: unknown[]): (string | ReactNode)[] {
  if (parts.every((p) => typeof p === 'string')) return [parts.join('')];
  return parts.map((p, i) =>
    // oxlint-disable-next-line react/no-array-index-key -- the parts of one message never reorder, so positions are stable keys
    isValidElement(p) || typeof p === 'object' ? <Fragment key={i}>{p as ReactNode}</Fragment> : (p as ReactNode),
  );
}
