---
packages:
  'prosebook': minor
---

### `prosebook/react` asks for React 19, as it always needed

Its peer range said `>=18`, but the binding uses `use` and renders a context as its provider.
