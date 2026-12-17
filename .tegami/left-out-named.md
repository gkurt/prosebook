---
packages:
  'prosebook': patch
---

### The last line of `generate`, `lint`, `scan` and `status` names each broken entry left out

`generate` said the files were current and `lint` that warnings alone exit 0, with the error only on stderr, further up.
