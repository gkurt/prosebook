---
packages:
  'prosebook': patch
---

### The docs reader skips `<script>`, `<style>` and MDX exports with blank lines, reads MDX comments and containers, and leaves `formatted-by-hand` off

In MDX, `{/* prosebook-ignore */}` works as `<!-- -->` does, and a heading's `{/* #id */}` is no words. A container's `:::warning Title` gives its title as a heading. `fronted-modifier` says a placeholder in the opening as written.
