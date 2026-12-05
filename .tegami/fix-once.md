---
packages:
  'prosebook': patch
---

### One `lint --fix` makes every fix `path` and `contractions` find

A path with two kinds of separator is spaced in one run. `Do not … DO NOT` becomes `Don't … DON'T`. In the docs, `lint --docs --fix` places fixes past footnote marks, emphasis, escapes and links, in list items and table cells alike, in a paragraph with an apostrophe, and in a phrase said more than once.
