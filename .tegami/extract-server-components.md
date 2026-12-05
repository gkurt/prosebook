---
packages:
  'prosebook': patch
---

### `extract` writes server reads in server components

An `async` component, or one in a Next app's `app` folder in a file with no `"use client"`, reads `t` and `rich` from the app's `createServerCopy` reader in place of `useCopy()` and `<Text>`, which fail there.
