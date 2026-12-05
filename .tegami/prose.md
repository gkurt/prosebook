---
packages:
  'prosebook': minor
---

### `prosebook/prose`: Prose, Slashy's writing model, as a judge and a translator

`proseJudge()` answers the guidelines' questions and rewrites an entry that breaks one; `proseTranslator()` is a `translate.model`. Both ask Prose's API with `fetch`, with no `ai` package, read `SLASHY_API_KEY`, and take `references`, samples of the copy's voice Prose matches.
