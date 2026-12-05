---
packages:
  'prosebook': patch
---

### `migrate` writes MF1 and MF2 that read back as the same message

An apostrophe ending an arm, or next to braces or tags, keeps its meaning in MF1. A quote before `|`, or before `#` outside a plural, no longer hides a `{x, list}` after it. MF2 writes a plain `{count}` next to its plural as `:string`, gives each selector's keys in one order, and reads an ordinal's offset as ordinal. `{d, date}` becomes `:date` and back as the same date. A skeleton's `scale/100`, which the formatter drops, is reported with the fix.
