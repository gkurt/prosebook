---
packages:
  prosebook: patch
---

### `extract` reads types from TypeScript 7.1

7.1 moved its API, so `extract` fell back to the syntax and wrote `{count}` with a number that didn't typecheck.
