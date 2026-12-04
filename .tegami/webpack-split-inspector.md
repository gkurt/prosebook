---
packages:
  'prosebook': minor
---

### webpack and Rspack take `split` and the copy inspector

`new ProsebookPlugin({ split: true })` splits a build for the browser by area, as Vite, Next and Bun do, and in development mode the copy inspector comes with deictic where it's installed.

### A split Next app whose `package.json` says `"sideEffects": false` keeps its areas' messages

The area files now carry a `package.json` of their own saying they have side effects, so a build no longer drops their imports.
