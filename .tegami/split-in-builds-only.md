---
packages:
  'prosebook': patch
---

### `split` splits builds only, so dev serves whole locales

Dev split each locale by area, which a build doesn't ship, and cost a large app's Vite dev server 0.9 GB, enough to run the server out of memory. Vite, webpack, Rspack, Next and Bun's dev server now load whole locales with `split` on. A build for the browser still splits by key.
