---
packages:
  'prosebook': minor
---

### An entry's `context` may be a list of notes, and merging duplicates keeps each context as an item of that list

`lint --fix --unsafe` used to join the merged entries' contexts into one sentence. The types, `todo`, XLIFF, the lint and the judge read each note on its own, and the copy inspector puts a blank line between notes.
