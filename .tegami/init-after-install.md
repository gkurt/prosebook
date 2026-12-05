---
packages:
  'prosebook': patch
---

### `init` adds the integration in the run that installs deictic

It finds deictic by path, which Node's cache of the failed lookup hid, and trusts what landed over the install's exit code, as pnpm 11 exits non-zero over ignored build scripts.
