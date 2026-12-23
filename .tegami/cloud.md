---
packages:
  'prosebook': minor
---

### `prosebook login` and `prosebook/cloud`: a judge and a translator with no model key

`prosebook login` signs in through the browser, and `cloudJudge()` and `cloudTranslator()` in the config ask Prosebook's cloud, with $1 of requests free each month. `prosebook whoami` says what's left, and `prosebook logout` signs out. `PROSEBOOK_TOKEN` signs in where no browser can.
