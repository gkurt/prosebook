---
packages:
  'prosebook': patch
---

### `init` in a Next.js app writes `importExtension: ''` in the config, so the first `next build` doesn't fail on it
