---
packages:
  'prosebook': minor
---

### `split` ships each key with the code naming it, not each area

A shell naming one key of an area used to carry the whole area. Each area's keys now part by the chunks that load the code naming them, so the shell carries only its own keys. A part with every locale in the bundle doesn't wait on a top-level `await`, so its messages merge into the chunk naming them. The build follows `imports` in `package.json` and `paths` in `tsconfig.json` to see where each module loads, as aliases such as `#/` are. Lazy locales still load area by area, a file per chunk.
