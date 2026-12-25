---
packages:
  'prosebook': minor
---

### The voice guidelines are written as plain advice

Each guideline now says what to write in full sentences, such as "The label over a value should name the field as a noun", with examples after. The descriptions of the checked `voice` rules are too. `voice/performing` now opens with "Don't write like an ad", and also fails praise for the product and claims the reader can't check, such as "The fastest way to manage your team". A verdict or an approval holds for the words of the guideline it was given, so every entry is asked of the judge again, and an approval against a voice guideline has to be given again. Run `prosebook generate` and `prosebook judge` after updating.

### Copy can use "it" when the message says what "it" is

`voice/familiar-context` failed every pronoun, sound copy such as "Copy the link and share it" included. It now fails a pronoun only where the message doesn't name the thing, and stays stricter on `its` and `their`. The `voice/pointing` check finds only `its`, `their` and `there`, and is a warning under `strict` too.

### A language model judge reads each guideline once

`languageJudge`, `proseJudge`, `claudeJudge` and `codexJudge` sent each guideline three times and spelled out every question. Each guideline is now sent once, which cuts a request's input tokens by more than half. A `Judge` of your own gets the same list as `guidelines`, beside `questions`.
