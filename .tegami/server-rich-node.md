---
packages:
  'prosebook': minor
---

### `createServerCopy`'s `rich` returns one React node, each element in it keyed

It returned the parts as an array, which React warned about.
