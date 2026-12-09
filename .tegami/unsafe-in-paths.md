---
packages:
  'prosebook': patch
---

### `lint --fix --unsafe <paths>` merges only the duplicate groups with an entry in those paths

It was refused with paths. Each group is merged whole, its entries in other files too, and a judge's rewrites are written only in the paths named.
