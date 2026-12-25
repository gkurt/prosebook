## prosebook@0.41.0

### The voice guidelines are written as plain advice

Each guideline now says what to write in full sentences, such as "The label over a value should name the field as a noun", with examples after. The descriptions of the checked `voice` rules are too. `voice/performing` now opens with "Don't write like an ad", and also fails praise for the product and claims the reader can't check, such as "The fastest way to manage your team". A verdict or an approval holds for the words of the guideline it was given, so every entry is asked of the judge again, and an approval against a voice guideline has to be given again. Run `prosebook generate` and `prosebook judge` after updating.

### Copy can use "it" when the message says what "it" is

`voice/familiar-context` failed every pronoun, sound copy such as "Copy the link and share it" included. It now fails a pronoun only where the message doesn't name the thing, and stays stricter on `its` and `their`. The `voice/pointing` check finds only `its`, `their` and `there`, and is a warning under `strict` too.

### A language model judge reads each guideline once

`languageJudge`, `proseJudge`, `claudeJudge` and `codexJudge` sent each guideline three times and spelled out every question. Each guideline is now sent once, which cuts a request's input tokens by more than half. A `Judge` of your own gets the same list as `guidelines`, beside `questions`.

### `voice/unfinished-work` and `voice/development-status` keep remarks on the work out of the copy

The check finds the common wordings, such as "has not been tested yet", "not yet implemented" and `TODO: …`, in the copy, each entry's context and the docs. The guideline has the judge weigh the rest. Every entry is asked of the judge again for the new guideline, so run `prosebook judge` after updating.

### `prosebook/subscription`: a judge and a translator on your Claude or ChatGPT plan

`claudeJudge()` and `claudeTranslator()` ask Claude through Claude Code, and `codexJudge()` and `codexTranslator()` ask an OpenAI model through Codex, as whoever is signed in to the CLI on this machine, with no API key. Each CLI runs without its own system prompt, your settings, MCP servers, skills or the project's instructions, so an answer rests on the entry and the guidelines.

## prosebook@0.40.0

### `prosebook login` and `prosebook/cloud`: a judge and a translator with no model key

`prosebook login` signs in through the browser, and `cloudJudge()` and `cloudTranslator()` in the config ask Prosebook's cloud, with $1 of requests free each month. `prosebook whoami` says what's left, and `prosebook logout` signs out. `PROSEBOOK_TOKEN` signs in where no browser can.

### `check` and `scan` run in about half the time on a large catalog

## prosebook@0.39.0

### `voice/performing`, a guideline against copy written for effect

The judge finds slogans, punchlines and clipped fragments, such as `Off frontier models, fast.`, and `check` fails on them. The guide tells an agent to rewrite the line from the plain fact and leaves approving it to a person. Entries already judged are asked again, since the guidelines changed. The `playful` preset turns it off.

## prosebook@0.38.2

### Native targets pick plural forms by CLDR 49's rules

### `extract` reads types from TypeScript 7.1

7.1 moved its API, so `extract` fell back to the syntax and wrote `{count}` with a number that didn't typecheck.

## prosebook@0.38.1

### The last line of `generate`, `lint`, `scan` and `status` names each broken entry left out

`generate` said the files were current and `lint` that warnings alone exit 0, with the error only on stderr, further up.

### The copy inspector's **Mark for removal** is a toggle beside Save

It was a checkbox under More. Pressed, the entry is saved with `remove: true`.

## prosebook@0.38.0

### `lint --fix --unsafe <paths>` merges only the duplicate groups with an entry in those paths

It was refused with paths. Each group is merged whole, its entries in other files too, and a judge's rewrites are written only in the paths named.

### An entry's `context` may be a list of notes, and merging duplicates keeps each context as an item of that list

`lint --fix --unsafe` used to join the merged entries' contexts into one sentence. The types, `todo`, XLIFF, the lint and the judge read each note on its own, and the copy inspector puts a blank line between notes.

## prosebook@0.37.1

### `split` splits builds only, so dev serves whole locales

Dev split each locale by area, which a build doesn't ship, and cost a large app's Vite dev server 0.9 GB, enough to run the server out of memory. Vite, webpack, Rspack, Next and Bun's dev server now load whole locales with `split` on. A build for the browser still splits by key.

## prosebook@0.37.0

### `split` ships each key with the code naming it, not each area

A shell naming one key of an area used to carry the whole area. Each area's keys now part by the chunks that load the code naming them, so the shell carries only its own keys. A part with every locale in the bundle doesn't wait on a top-level `await`, so its messages merge into the chunk naming them. The build follows `imports` in `package.json` and `paths` in `tsconfig.json` to see where each module loads, as aliases such as `#/` are. Lazy locales still load area by area, a file per chunk.

### `serverOnly` keeps the keys only a server reads out of the browser

An API's error messages shipped to the page wherever the code there named them, as a contract the server and the page share does. `prosebook({ serverOnly: ['api-errors.*'] })` names keys a build for the browser drops whatever names them, split or not, under Vite, Bun, Next, webpack and Rspack. A server build keeps the ones its code names.

## prosebook@0.36.1

### A relative time reads one day until 42 hours

A time 38 hours back read "2 days ago", while a heading going by the calendar said "Yesterday" above it. A day now rounds up to two only from 42 hours, as other date libraries count, so it reads "yesterday". The other units round as before.

## prosebook@0.36.0

### `import` writes each file once, so thousands of keys take a moment, not a minute

### i18next's `{{x}}`, numbered tags and `$t()`, a plain `{count}` beside its plural, and a translation dropping its plural each get an error that says the fix

### A lazy locale builds in an unminified Vite SSR build, such as SvelteKit's

### `scan` is more precise about calls, logs, test folders and dates

A call counts by its root only one level down, so `toast.classList.replace(…)` is no toast. `window.alert`, `window.confirm` and `Alert.alert` count. Logs (`log`, `logger`, `console`, `Sentry`) are passed by unless `scan.skipCalls` says otherwise. `__tests__`, `__mocks__`, `mocks`, `testing` and `fixtures` folders, `*-test.*` files, tools' configs and `eslint-rules` aren't read. `toDateString()` and `toTimeString()` are formatting in code, and `Math.round(n)` before a unit is named as the value, found once.

### `scan` and `lint` read JSX in `.js` files, and name the files they can't parse

### `init` in a project with no `src` scans from its root and generates into `copy/generated`

### A draft context, as `extract` writes it, isn't linted

The catalog already warns of it until it's rewritten.

### A translation named as no locale is, `de_DE`, is refused with the tag to name it, at load and on `import`

### scan finds a sentence whole across its inline elements, each a tag, as extract writes it; extract makes a `<br />` or a component between words an empty tag

### `scan` with no catalog lists formatting done in code

`--strict` fails on it and `--format sarif` lists it, and the counts say `1 string`.

### A catalog edit updates the page in place beside Tailwind v4, which reloaded it

### `extract` writes server reads in server components

An `async` component, or one in a Next app's `app` folder in a file with no `"use client"`, reads `t` and `rich` from the app's `createServerCopy` reader in place of `useCopy()` and `<Text>`, which fail there.

### The copy inspector opens in Vue and Svelte apps on Vite

### `prosebook/react` runs on React 18

It crashed there on React 19's `use`.

### prosebook takes TypeScript 5 and up

Its types check on TypeScript 5.0. Only `extract` reads types through TypeScript 7, and without it reads the syntax.

### `formatted-by-hand` reads `{count}M` as millions, not minutes

### `scan` reads a JSX sentence whose value holds `&&`

Only its words are tested for code, not its values'.

### `init` in a Next.js app writes `importExtension: ''` in the config, so the first `next build` doesn't fail on it

### `quotes` passes an attribute written in the text, `rel="me"`, which its fix rewrote

### `extract` keeps a no-break space at a run's ends and a picked literal's own spaces

### `prosebook/prose`: Prose, Slashy's writing model, as a judge and a translator

`proseJudge()` answers the guidelines' questions and rewrites an entry that breaks one; `proseTranslator()` is a `translate.model`. Both ask Prose's API with `fetch`, with no `ai` package, read `SLASHY_API_KEY`, and take `references`, samples of the copy's voice Prose matches.

### `extract` types placeholders through the projects a solution-style `tsconfig.json` references

As `npm create vite` writes it. It names the files no project holds, whose placeholders the code alone typed.

### `init` adds the integration in the run that installs deictic

It finds deictic by path, which Node's cache of the failed lookup hid, and trusts what landed over the install's exit code, as pnpm 11 exits non-zero over ignored build scripts.

### `duplicate` takes entries with no kind or surface as one role only where their translations agree

### `lint --strict` fails on warnings too, `voice/pointing` passes words in double quotes, and `voice/colon-clause` passes a colon before a list of five or more items

The tools' own messages name what they point at: `remove the entry`, `add the word to lint.properNouns`, `repeats app.save in the same role`.

### extract types placeholders through the project's TypeScript 5 or 6 too, and names the version it read

A value of strings and numbers both is given as `String(x)`, so the app still type-checks.

### A bad option is said in a line, `--version` says the version, and an option the command doesn't read is refused

### `check` ends naming the steps that failed

### With no config, lint asks for one before `approve`, and says under `--docs` that it reads the docs

Its likely names are counted by the strings they stand in, not their places.

### `init` offers `extract` only where there is JSX, and `extract` says it leaves a named `.vue` or `.svelte` file as it is

`init`'s Vite snippet no longer assumes React, and its links point to the integrations in API.md.

### `lint --docs --fix` writes the safe fixes into the Markdown, and `voice/colon-clause` reads the docs

`path` is off in the docs, `no-em-dash` passes a list item opening with its term, and a contraction of `DO NOT` stays upper case.

### `migrate` writes MF1 and MF2 that read back as the same message

An apostrophe ending an arm, or next to braces or tags, keeps its meaning in MF1. A quote before `|`, or before `#` outside a plural, no longer hides a `{x, list}` after it. MF2 writes a plain `{count}` next to its plural as `:string`, gives each selector's keys in one order, and reads an ordinal's offset as ordinal. `{d, date}` becomes `:date` and back as the same date. A skeleton's `scale/100`, which the formatter drops, is reported with the fix.

### `sentence-case` passes names cased past their first letter and code names, `GitHub` and `Client.Link`, and starts a sentence past an emoji or a `[Label]`

### A word's ending picked in code, `{n > 1 ? 's' : ''}`, is no text to `scan`, and `extract` leaves it with a warning to make the sentence a plural

### `createServerCopy`'s `rich` returns one React node, each element in it keyed

It returned the parts as an array, which React warned about.

### `whitespace` reads an empty tag, `Active <time></time> ago`, as the slot it is

### One `lint --fix` makes every fix `path` and `contractions` find

A path with two kinds of separator is spaced in one run. `Do not … DO NOT` becomes `Don't … DON'T`. In the docs, `lint --docs --fix` places fixes past footnote marks, emphasis, escapes and links, in list items and table cells alike, in a paragraph with an apostrophe, and in a phrase said more than once.

### The docs reader skips `<script>`, `<style>` and MDX exports with blank lines, reads MDX comments and containers, and leaves `formatted-by-hand` off

In MDX, `{/* prosebook-ignore */}` works as `<!-- -->` does, and a heading's `{/* #id */}` is no words. A container's `:::warning Title` gives its title as a heading. `fronted-modifier` says a placeholder in the opening as written.

### `plural-one` passes a written `1` in a translation whose language says one for 1 alone, and a language ICU has no plural rules for is held to none

### scan reads a component's text props (`text`, `heading`, `content`, `buttonText`, …) and the labels of menu and option records in `.ts` files

## prosebook@0.35.0

### The copy inspector's popup keeps the page's scroll (deictic 0.12.1)

### webpack and Rspack take `split` and the copy inspector

`new ProsebookPlugin({ split: true })` splits a build for the browser by area, as Vite, Next and Bun do, and in development mode the copy inspector comes with deictic where it's installed.

### A split Next app whose `package.json` says `"sideEffects": false` keeps its areas' messages

The area files now carry a `package.json` of their own saying they have side effects, so a build no longer drops their imports.

## prosebook@0.34.0

### prosebook init installs deictic for the copy inspector, and adds prosebook to the bundler's config

Where the project can't import deictic, `init` installs it with the project's package manager (`--no-install` only says the command), and adds prosebook's integration to the Vite, Astro, webpack or Rspack config, or wraps Next's or Metro's, printing the snippet where it can't tell where. The server's record of reads now stops once the last dev server using it closes.

### The copy inspector's key is a purple tag in deictic's caption, and hovering the key in the Copy tab outlines the string

Its own label over the string could cover deictic's caption. In the tab, More starts closed each time, and Save shows its keys as caps in place of a hint beside it.

### The copy inspector is a deictic plugin: install deictic and every integration adds it, merged into an app's own deictic

`prosebook/deictic` is the plugin, and its edits land in deictic's history, so undo takes them back. `prosebook/inspector` is gone, `inspect` takes `{ shortcut }` as a deictic shortcut, `prosebook/bun`'s `inspector()` is async and answers deictic's routes, the playground's `endpoints` is `standalone`, deictic's `Standalone`, and `editEntry` hands back each file's new text instead of writing it.

## prosebook@0.33.1

### test-text passes a literal of one word, which is more often test data equal to a label than copy

## prosebook@0.33.0

### test-text reads only what a test expects of the page, and a placeholder only beside a phrase of the message's own

A matcher's argument or a locator's text counts, less what the file also puts in; a number fills only `#` and `{n, number}`.

## prosebook@0.32.1

### test-text passes the values a test hands copy.t and copy.match

## prosebook@0.32.0

### test-text passes codes, keys and arms that are only a placeholder; prosebook/test's copy formats values and matches a text's start or end

## prosebook@0.31.0

### `prosebook/test` finds the page's text by key, and `scan` finds tests that say the copy's words

`copy.t('cart.checkout')` and `copy.match('cart.items')` read the catalog's YAML as it is now, with no setup or generated
modules. `match` gives a regular expression that matches any text where a placeholder isn't given, and any arm where a plural
or select isn't given, and with `distance` text a few characters off. `scan` and `check` warn of test literals that a message says (`test-text`, over `scan.tests` and the
test files under `scan.dirs`), `scan --fix` rewrites them to read the catalog, and `diff` names the tests still saying an
entry's old text.

## prosebook@0.30.0

### `scan` passes constants, camel case and the options a call is given by, and `lint --fix --unsafe` removes exemptions no longer needed

`ORPCError('UNAUTHORIZED')` and `NotYourMessageError('sendNow')` are codes, as `'not-found'` was. A name in `scan.calls` or
`scan.skipCalls` matches a call's whole name, `PlatformError.systemError`, as well as its first part. In an options object a call
is given, only a property `scan.properties` or `scan.scriptProperties` names is read as text; any other is read only where it is
more than a word, so `{ _tag: 'Unknown', module: 'ChildProcess' }` passes.

An exemption an entry no longer needs is removed by `lint --fix --unsafe`, and its `allow` with it once empty; `lint` says how
many there are.

## prosebook@0.29.0

### A key written twice costs only its second entry, and an unquoted `: ` says to quote the value

A catalog or translation file with a key written twice, as a merge leaves it, lost every entry in it. Now the error names
the key and both lines, and the second entry is left out. A value holding `: ` unquoted, `en: Note: the name shows.`, says to
quote the value rather than giving the YAML parser's error. And an ellipsis no longer ends a sentence: `Importing… 3 files
left.` is one sentence to `sentence-budget`.

### `scan` names error subclasses alone, passes codes and calls for a model by, and reads chosen properties in any script

`scan.calls` and `scan.skipCalls` take regular expressions beside names: `/.Error$/` names `TeamError` and every other class
ending in `Error`, not `Error` itself. Text a call or a property is given that opens with a name in brackets, `[React] useDrawer
must be used inside a Drawer.`, is a developer's and isn't read; `scan.developerText` sets how such text starts, or `false`. A lowercase string with no space given to a call or a property is a code or a category, not text:
`new TeamError('not-found')` and `{ message: 'messages' }` are passed by. `scan.skipCalls` names calls whose arguments no person
reads, as a prompt for a model, and nothing in them is reported. `scan.scriptProperties` names the properties read in any
script, not only in components: `message`, as before, unless set, and `problem` added by `['message', 'problem']`.
`scan.properties` no longer holds `message`.

A dot after no word, as in `Type . or .. for a folder.`, no longer ends a sentence for `sentence-budget`.

## prosebook@0.28.0

### `key()` marks a key that code names ahead of the read, and a read under `copy.has` is seen

`key('api-errors.not-found')` returns the key as given, typed as that key, and `Key<'api-errors'>` is any key of that area: one
helper for error classes and API contracts instead of each project's own. A read of a `const` holding a marked key is seen by the
build's check for reads it can't see, and so is a read under a `has` check of the same key, `if (copy.has(error.key))
copy.t(error.key)`, as `has` is false where the build dropped the message. Neither needs `prosebook-ignore` any more.

`scan` finds the text given to a class `scan.calls` names, `new AppError('…')`, and to `super('…')` in a class extending it, and a
`message` property's text in any script, not only in components.

### Vue's and Solid's providers stop waiting for relative times once unmounted

An app gone kept its last waits in the page's one clock, and a test environment that cancelled their timer left every later relative time unchanged.

## prosebook@0.27.1

### A relative time keeps updating when its timer fires a moment early

A timer firing while `Date.now()` still read short of the moment, or after the system clock was set back, left every relative time on the page as it was until the next one began waiting.

## prosebook@0.27.0

### `voice/tagline` finds a noun and a participle after a comma

`Slop, named` and `Every word in your app, written well.` are found, and the finding asks for the phrase whole, as `Guidelines against slop`. Entries on the `status`, `aria`, `label` and `choice` surfaces pass, where `Wi-Fi, connected` reads right. A warning under `recommended`, an error under `strict`.

## prosebook@0.26.0

### `voice/state-consequence`: a condition and the consequence make a whole sentence

A guideline the judge weighs: `When worktrees are enabled, each session works in a worktree`, not `Enabled, a session works in a worktree` or `Offline, the app queues each change`. `voice/fronted-modifier` finds the participles a pattern can; the judge finds a state written any other way.

### `voice/dangling-modifier` is `voice/fronted-modifier`, and finds a modifier opening a sentence whatever the modifier describes

`Opened from the Finder, the app…` is found as `Enabled, a session…` is: the finding asks for the subject or a whole clause first. A modifier no longer passes for a pronoun after the comma (`Unset, it is…`). An adjective on a noun (`Named values, with…`), a verb with the verb's object (`Added {name},`) and a series (`Generated, formatting, imports and whitespace hunks`) pass. Rename `voice/dangling-modifier` in `lint.rules` and `allow`.

## prosebook@0.25.1

### `prosebook diff` reads a base whose catalog, translations or lock pass 1 MiB

It failed with `spawnSync git ENOBUFS` there, as a lock holding many judges' verdicts does.

## prosebook@0.25.0

### `voice/dangling-modifier` finds a sentence opening with a modifier of a thing the sentence leaves out

`Enabled, a session works in a worktree` reads as the session being enabled: the finding asks for the thing by name, as `With worktrees enabled, a session…`. A warning under `recommended`, an error under `strict`.

## prosebook@0.24.1

### `lint --fix --unsafe` and `rename` rewrite keys in all of the project's source, and a merge names and writes its entry better

Keys are rewritten in every source file under the config's folder, `e2e/` included, not under `scan.dirs` alone. A group merged into `extract.shared` keeps the entry already there, or takes a key from its words (`common.saving`, then `common.saving-state` where that is taken) and is no longer left apart over a taken name. The kept entry's context is every context the group had, and it stands a blank line apart where the file's entries do. A key prefix something other than `t` or `rich` is called with, as a test's name is, is no longer warned of.

### `scan.dirs` reads a file it names

`scan: { dirs: ['src', 'desktop/app.config.ts'] }` reads the file, which was passed by silently.

## prosebook@0.24.0

### A judge or translate run cut short keeps what it had

`prosebook judge` writes the lock every few seconds, so a run killed or crashing midway keeps its answers and the next asks only the rest. Ctrl+C ends `judge` and `translate` by writing what they have, exiting with 130. A request that fails no longer stops the run: it goes on to the next entry or batch, and a model is given up on only once several of its requests fail in a row. `judgeCatalog` takes `save`, `saveEvery` and `signal`, and its run and `translateLocale`'s say `stopped`.

## prosebook@0.23.0

### A judge's `id` keeps its verdicts when the provider changes

`decisionJudge` and `languageJudge` take an `id`, the name the lock keeps the model's answers under. Without one the name is the provider's and the model's, so the same model through another provider was asked of the whole catalog again. Give the name the lock already has, `languageJudge(model, { id: 'anthropic.messages/claude-haiku-5-5' })`, to keep those answers.

## prosebook@0.22.0

### `localeRoutes` reads and writes a locale in the URL's path

`split` gives the locale and the path a router matches, `path` the same page in another locale, `alternates` every locale's URL for `hreflang`, and `redirect` where a server sends a request, by what the reader asks for.

### A GitHub action checks the copy on a pull request

`uses: gkurt/prosebook@main` runs `prosebook check`, uploads its findings to code scanning, and comments the copy the pull request changes, updating that comment on each push.

### `prosebook translate` asks a model for what a locale is missing

`translate.model` in the config, `languageTranslator(model)` from `prosebook/ai`, gets the prompt `todo --prompt` writes, a batch of entries at a time. Each reply is checked as `import` checks one: an entry that drops a placeholder is asked again with its problem, and left untranslated if it is still wrong.

## prosebook@0.21.0

### `npx prosebook lint` runs in a codebase with nothing set up

With no config file and no catalog, `lint` and `scan` read the text in the code under the strict rules, from `src` or the project's root, and say so.

### prosebook judge says the time left and the cost so far, in a terminal or not

The progress line counts requests, with the time left and the cost so far, rewritten in place in a terminal. Without a terminal, as an agent or CI reads the output, the line is printed at each tenth of the run, where the run used to print nothing until the end.

## prosebook@0.20.0

### A guideline can have its own threshold, and voice/phrases is 0.7

`judge.thresholds` sets a guideline's own threshold by rule name, over every model's: `{ 'voice/phrases': 0.7 }`. `voice/phrases` is 0.7 unless set, as Jev at 0.5 found phrases such as `Link sent to {email}` breaking the guideline. The lock keeps each probability, so a new threshold needs no new run.

### voice/own-words passes a thing that reads or writes in fact

`Couldn’t read the file` and `Tool calls that write` keep to the guideline, where read and write are what a tool does. The guideline's words changed, so `prosebook judge` asks again of every entry.

## prosebook@0.19.0

### The voice plugin checks pointing words, semicolons, colons before a clause and figurative verbs

Five checked rules join the guidelines, warnings under `recommended` and errors under `strict`, each finding with the fix: `voice/pointing` (`it`, `its`, `they`, `their`, `them`, and `there` for a place), `voice/of-its-own`, `voice/semicolons`, `voice/colon-clause` (a lowercase clause after a colon in a `description` or a `state`, an error excepted) and `voice/figurative-verbs` (`comes`, `says`, `asks for`). The docs leave them off unless `lint.docs` sets them.

### An entry's context is held to the same rules as the message

`voice/pointing`, `voice/of-its-own`, `voice/semicolons` and `voice/figurative-verbs` read each entry's `context` too, as the next writer copies the words of a context into the copy, and the writing guide says so. A rule of your own reads the context with `context: true`.

### voice/no-intent is folded into voice/own-words

`voice/own-words` asks for the noun and verb the product or the platform uses, the word a reader searches for: a schedule runs, a value is parsed, a switch is `Enabled` or `Disabled`. `voice/familiar-context` asks to name the thing every time, pronouns with a referent included. `voice/phrases` passes a phrase however long, `Password set for {email}`, and finds only a full sentence where a phrase would do. `voice/no-instructions` passes a hint for a gesture, `Drag to reorder`, and `voice/field-names` a heading such as `By kind`. Rename `voice/no-intent` to `voice/own-words` wherever an `allow` or `lint.rules` names the rule. The guidelines' words changed, so `prosebook judge` asks again of every entry, and `approve` again of each approval of a guideline.

### The judge's default threshold is 0.5

The product of the two answers about 0.7 each: at 0.7, Jev found one break in an app's copy, where 0.5 finds the real ones. Set `judge.threshold: 0.7` to keep the old verdicts.

### check fails on an entry not judged as written

`prosebook check` names each entry the lock holds no verdict on as written and fails, so an entry nobody ran `prosebook judge` on fails CI; `judge.unjudged: 'warn'` warns instead. The writing guide asks for `prosebook judge` before the work is done.

### The inspector runs on a page with no dev server

`prosebook/inspector` exports `install`, which takes a `fetch` of its own, and `prosebook/playground`'s `endpoints` answers it in the browser over a catalog's files held in memory, keeping each edit.

## prosebook@0.18.0

### The same words in two roles keep a verdict each

Text in code or the docs saying the same words in two roles, a heading and a table cell, was asked again on every `prosebook judge`, each role's verdict replacing the other's in the lock, so `judge --check` never passed. The lock now keeps an answer per role.

### A judge run that fails before any answer no longer says the lock had every entry

### lint and judge take paths

`prosebook lint copy/catalog/billing.yaml` keeps the findings to the entries in those files, catalog, translation or code, and `prosebook judge src/settings` asks the models of those entries alone. A path holding no entry fails with what to name instead, and one holding only docs says to add `--docs`.

### Judges are trusted in order, each by its own threshold, and can be declared without being asked

With several judges, the first in `models` that answered an entry decides it, where their probabilities were averaged: list the model you trust most first. A judge's own `threshold` reads its answers over `judge.threshold`, as a language model's seldom reach the 0.7 a decision model's do. `ask: false` on a judge, as `decisionJudge` and `languageJudge` take it, keeps a model no run can ask here, as without its key: `judge` and `--check` pass it by, its answers in the lock still count, and the next model decides where it hasn't answered.

### A judge can suggest a rewrite

`languageJudge` from `prosebook/ai` judges through a language model such as Claude Haiku, answering the same questions a decision model does, and rewrites an entry it finds breaking a guideline. `lint` shows the rewrite under the guideline, and `lint --fix --unsafe` writes it. A `Judge` of your own suggests by giving `suggestion` beside `probabilities`; one that drops or changes a placeholder is left out.

### The lint reads your docs with --docs

`prosebook lint --docs README.md docs` holds the prose of Markdown files to the same rules and guidelines as the copy, and so do `judge --docs` and `approve --docs`: each heading, paragraph, list item, table cell and quote, with code blocks passed by and code spans read as placeholders. With no paths, `--docs` reads the files the config's `docs` names.

## prosebook@0.17.0

### The writing guide stays as written when Bun and Node format its samples differently

A guide whose format samples another runtime wrote is kept while the formats it shows are unchanged, so a build under Bun no longer rewrites the guide Node generated, and `generate --check` passes on it.

### A build writes nothing

Vite, Astro, Next, webpack, Rspack and Bun builds bundle the catalog as it reads, leave `src/copy/`, the writing guide, the schema and the lock as they are, and fail with the fix where a generated module is missing: commit `src/copy/`, or run `prosebook generate` before the build. Dev servers still generate on start and on every edit.

## prosebook@0.16.0

### The inspector's shortcut can be changed

`inspect: { modifiers: ['Control', 'Shift'], button: 'right' }` on any integration holds other keys to show each string's key, and
presses another button to edit it. The keys are held exactly, so Alt-click no longer opens the inspector with Shift or Control also
held.

## prosebook@0.15.0

### A list format can join with a separator: "Ann · Draft · 2 new commits"

A list format's `separator` joins the items with it alone, in place of `Intl.ListFormat`'s commas and "and": `formats.list.facts:
{ separator: ' · ' }`, set per locale under `formats.locales`, read by `{facts, list, facts}`, `{$facts :list format=facts}` and
`copy.list(items, 'facts')`, or given in code as options. Every list now leaves out empty items, `null`, `undefined` and `false`,
so `[author, draft && 'Draft']` needs no filtering; list arguments are typed to take them. The writing guide shows the format,
and scan reports `.join(…)` in a component with any separator a person reads (`' · '`, `' / '`), naming the list format with that
separator, not only `', '`.

### A relative time read as a string stays current in every binding

A component reading a message with `t` (or `rich`, or `relative`) now renders again when a relative time in it next reads
differently, as `<Text>` did, and nothing else does: React and Preact render the component whose `useCopy()` read it, Vue, Solid
and Svelte rerun only the template, effect or `computed` that read it. It shares the one timer `<Text>` uses, which now goes
through the same reads. `live: true` is left for reads made straight from the copy, outside any binding.

### A number format can climb a ladder of units: "512B", "1.5 kB", "1 MB"

A named number format's `ladder` shows a number in the largest of its units it has one whole of: bytes by 1000 or by 1024
(`per`), bits per second, or any series of `Intl` units, each with its own `per` (60 minutes to the hour) and options
(`unitDisplay: 'narrow'` on bytes alone). `steps` read the number in its unit, so "tenths below 10" is one step, and the unit is
checked after rounding: 999,999 bytes is "1 MB", not "1,000 kB". Messages and `copy.number` show it alike; the writing guide shows
it in each of its first units and where rounding carries into the next; `.match` and native targets refuse it, as they do steps.

### A format's `more`, `separator` and `now` are text or an entry

**Breaking.** A list's `more` and a relative time's `now` no longer take an entry's key as a string: a string is now text, in the
catalog's syntax (`now: 'just now'`, `more: '{count, plural, other {# more}}'`), set per locale under `formats.locales`, and
`{ entry: 'time.now' }` names an entry, translated as any entry is. A config still naming a key fails as the catalog loads, with
the fix. A list's `separator` takes the same two. A tag in what a format says, `separator: '<dot> · </dot>'` or
`now: '<em>just now</em>'`, renders through the renderers a rich read or `<Text>` is given, as the message's own tags do, so a
separator, "and 2 more" or "just now" can be an element; `t` and code read its text.

### Scan finds numbers rounded or given a unit in code

In components, `n.toFixed(1)`, `n.toPrecision(3)` and a value with a unit written after it (`{size} MB`, `` `${ms} ms` ``,
`pct + '%'`) are reported as formatted in code: they ignore the locale and keep English order. Each names the `copy.number` call
with the options it works out (`style: 'unit'`, the fraction digits), or the named format that shows the same. Styles, attributes
no person reads, CSS units and `Number(n.toFixed(2))` are left alone. API.md says what formatting from code costs per call.

### `copy.compare` sorts text in the copy's locale

`copy.compare(a, b, options)` compares as the copy's current locale sorts, with `Intl.Collator`'s options (`numeric` puts "file9"
before "file10", `sensitivity: 'base'`), and `copy.collator(options)` is the collator itself, made once per locale and options.
Every binding's reader has both. Scan reports `localeCompare` and `new Intl.Collator()` given no locale in components, except
on ids and ISO times (`a.id`, `b.createdAt`), which sort as raw strings. A format named by the same options object each call,
as a named format is, now finds its formatter without serializing the options.

### The writing guide shows what "now" and "more" say

A relative format with a `now` entry is shown in WRITING.md as the entry reads, past and future where they differ ("just now / in
a moment"), not "(time.now says now)"; a list format's `more` entry shows as it reads too ("Ann, Bob, and 2 more").

## prosebook@0.14.0

### `migrate` no longer reports a list with `more` as rendering differently

A list's rest and a relative time's now, said by another entry, render the same in both syntaxes when `migrate` compares them.

### Relative times: `{at, relative}` says "5 minutes ago" from the time itself

A message takes a `Date`, milliseconds or ISO string as `{at, relative}` (MF2 `{$at :relative}`), and code says the same with
`copy.relative(at, format)`, which replaces `copy.relative(value, unit)`. Named formats under `formats.relative` set the units,
rounding, `Intl` options, an entry for "just now" and a switch to a named date format; formatters can define one in code. The
copy's `now` option is its clock, a server's render time held until hydration; `<Text>` in every binding re-renders itself when
its time next reads differently, and `live: true` refreshes other reads by bumping `version`. The writing guide, scan, types,
pseudo-locale and native targets know it. The generated index imports it only where something says a relative time; the
runtime's budget is now 4.5 KB.

### The strict lint lets "just now" through

`banned-word` still finds "just" saying something is easy, and passes "just now", which says when.

## prosebook@0.13.3

### Generated files tell linters and formatters to leave them alone

The modules `generate` writes open with `/* eslint-disable */` (ESLint, oxlint, `bun lint`), Biome's, Deno's and dprint's
whole-file ignores and `@generated`, and put `// prettier-ignore` before each statement for oxfmt, Prettier and `bun fmt`,
which have no whole-file ignore for JavaScript. `WRITING.md` sits in a `prettier-ignore` range under `markdownlint-disable`;
the Rust target carries `rustfmt_skip`, Swift `swiftlint:disable all` and `swift-format-ignore-file`, Kotlin ktlint's
`Suppress`. Ignoring `src/copy/` in your tools' config is still the surest way; `catalog.schema.json`, being JSON, needs it.

### The inspector is one gesture: Alt-click a string to edit it, in a leaner dialog

The dialog opens below the string, on its text in the locale read and the source beside a translation, with lint's findings and fixes; the rest of the entry sits under More, which stays open once opened; a click outside closes it, as Esc does. Open in editor, in the dialog, takes the place of Alt-click and Alt-Shift-click, and opens the file of the field last in focus. The YAML tab is gone, and with it `EntryYaml`: `editEntry(config, key, fields, write)` takes the fields alone, and `EntryView` no longer has `files` or `yaml`.

## prosebook@0.13.2

### Linting text in code reads two-string picks in their sentence, names placeholders for their values, and suggests fewer proper nouns

A ternary between two strings stays in its JSX sentence: `{n === 1 ? 'hop' : 'hops'}` reads as a plural on `n`, any other test as a select, so each arm is linted in place. A placeholder is named for the value it shows past formatting calls: `${rate.toFixed(1)}` is `{rate}`, not `{value}`. `path` passes a lone separator with no capital after it (`origin → {hops}`). The `lint.properNouns` suggestion leaves out words the text also writes in lowercase, which are Title Case labels rather than names. Helpers of tests and stories (`A.spec.helper.tsx`) are left out of the scan.

## prosebook@0.13.1

### Fewer false positives when scanning and linting text in code

`scan` reads JSX text with values in it (`restart from {clientName}.`) as one sentence, decodes entities such as `&nbsp;`, skips class strings, and skips JSX in tests and stories. `<Tooltip label>` gets the tooltip role. `path` now ignores a trailing arrow and a single slash. `no-em-dash` names the dash it found and asks for an en dash in ranges. The lint summary counts findings per rule, notes that warnings alone exit 0, and suggests `lint.properNouns`.

### The package ships CHANGELOG.md, and the writing guide mentions each language's form of `you` only when the catalog has translations

### scan leaves the formatters module out, so its `Intl` formatters are not reported as formatted in code

### Judged guidelines are said once per entry, the lock keeps each entry's verdicts on one line, and `voice/phrases` takes a long phrase as a phrase

`lint` and `judge` print one line per entry, listing every guideline it breaks, and print each guideline's text once at the end.

## prosebook@0.13.0

### `voice/familiar-context` and `voice/phrases`: a sentence names what it's about rather than leaning on `It` or `they`, and a phrase stands where a phrase does

`prosebook judge` weighs each guideline with the others the entry is held to.

### `prosebook judge` holds each entry to the guidelines through decision models, `decisionJudge` from `prosebook/ai`, and keeps the verdicts in the lock for `lint`

`judge.prompt` tells the models about the app, and `prosebook approve` passes an entry as written until it changes.

### `tone.formality` takes a form of `you` per locale, said in each language's own words, and the `formality` rule finds the other form's pronouns

Without `tone.formality`, the rule holds a locale to the form most of its entries take.

### `catalog: false` lints the text in the code, with no catalog, and `prosebook approve` passes an entry against any rule

`prosebook lint`, `judge`, `approve` and `check` read the text `scan` finds, each string an entry of its own, its kind
and surface guessed from where it stands (a `<button>` is an action, an `<h1>` a name on a heading), which
`lint.guessed` sets severities for and `scan.roles` turns off; a
`prosebook-allow <rule>: <why>` comment exempts its line, and an approval holds wherever the words move until they
change. `scan --lint` holds a catalog project's hardcoded text to the rules too.

### `extends` gives the copy a tone, `plain`, `professional`, `friendly`, `technical` or `playful`, with the rules that go with it

The writing guide says the tone with an example per kind of string, `todo --prompt` says it and the form of `you`
translations take, and the judge reads it. `tone.areas` gives an area its own, and `definePreset` a team's own.

## prosebook@0.12.0

### `formatters`: number and date formats of the app's own, as code, named in messages and `copy.number` as any format is

## prosebook@0.11.0

### A catalog generated for another runtime than the installed one fails as it loads, saying which to update

### `copy.dir` and `dirOf`: the direction a locale's text runs in, for `<html dir>`

### `prosebook/metro`: the catalog in a React Native or Expo app, pruned in production bundles and updated in place in dev

### A named number format's `steps` show a number otherwise from a size up: `$9.99`, but `$13`

### `prosebook/webpack`: the catalog in a webpack or Rspack build, pruned in production and updated in place in dev

### `prosebook/playground`: generate, lint and fix a catalog held in memory, in a browser

### The `ellipsis` finding reads "ellipses should be one character: …"

### `timeZone`: a copy shows dates in the zone it is given, so a server-rendered date hydrates as the same day

## prosebook@0.10.3

### The writing guide shows each number and duration format at several values

`WRITING.md` lists a number format at 1,234.5, 12 and -0.25, "$1,234.50 · $12.00 · ($0.25)", and a duration format at 850 ms, 4.2 seconds, 3 minutes 5 seconds and over an hour, "0.9s · 4.2s · 3m 5s · 1h 2m", so formats that differ only on a whole amount, a negative one or the seconds no longer look alike.

## prosebook@0.10.2

### A duration's fraction of a second drops its trailing zeros and counts as a unit

With `fractionalDigits: 1`, 12 seconds is "12s" rather than "12.0s", and with the default `units` of 2, 3 minutes 5 seconds is "3m 5s" rather than "3m 5.0s". Digital keeps every digit, and `fractionalDigits` is 1 to 3.

## prosebook@0.10.1

### `scan.ignore` keeps a scan check out of folders

`{ 'formatted-in-code': ['src/server', '**/*.server.ts'], '*': ['src/admin'] }` leaves code no person reads unreported, by path or glob, one check or all of them. `Intl.DateTimeFormat().resolvedOptions()` is no longer reported as formatting.

### Durations show fractional seconds

A duration format's `fractionalDigits` writes "4.2s" where milliseconds wrote "4s 200ms".

## prosebook@0.10.0

### The writing guide says the `voice` guidelines against the habits of generated copy

Labels as nouns, the app's own words, no intent given to things, no instructions on a control, and placeholders that read right with every value. On for an English source; `lint.rules: { 'voice/*': 'off' }` turns them off, as `<plugin>/*` does for any plugin.

### The inspector outlines only the string under the pointer

Where one element holds several strings, the outline goes around the one found, a box per line it wraps over, not the whole element. The edit dialog's Save button says "Checking…" and "Saved" itself, so its row no longer wraps while saving.

### `prosebook find`: the entries that say it already, before adding another

`prosebook find "Save changes" --kind action` lists the entries saying those words, the closest first, so a string the catalog has is read again rather than written twice. The writing guide tells whoever writes next to run it before adding an entry.

### API.md: reading the catalog in end-to-end tests

A test finds the page's text with `copy.t(key)` over the generated catalog, so a copy edit doesn't break it.

### `prosebook/astro`: the catalog in an Astro site

`integrations: [prosebook()]` generates, prunes each build to the messages its pages and scripts read, and puts the inspector on every page in dev, a page with no script included. A page reads with `t` and `rich` in its frontmatter and markup (`rich('home.terms', { link: (chunks) => <a href="/terms">{chunks}</a> })`), and an edit reloads it with the new text. A strict build fails on an unseen read in an `.astro` file, and `scan`, `rename` and pruning read `.astro` files.

### The inspector traces text the server rendered

Under Vite and Astro, Alt-pointing at text a server render read, and not the browser, finds its entry, so the dialog edits and comments on it as on any other.

### `scan` finds numbers, dates and lists formatted in code

`toLocaleString()`, `toLocaleDateString()`, `new Intl.NumberFormat(…)` and the other `Intl` formatters, and `.join(', ')` in a component, show the browser's locale where the copy shows its own. `prosebook scan` lists each with the copy's method to read instead, and the named format whose options match the ones written out; `scan --strict` fails on them.

### `min`: a plural's count that is never 1 needs no `one` form

`min: { sites: 2 }` on an entry makes `plural-forms` ask only for the forms counts from 2 take: English and German need no `one` arm, while Russian still needs `one` (21 sites) and Polish `few`. `todo` and `export` tell translators the count is always 2 or more.

### `plural-one` accepts `one {# failed} other {# failed}`

It warns of a `one` arm saying what `other` says only where `other` counts a plural noun (`# files`), naming the singular to write. A count followed by a word with no singular, such as `# failed` or `# unread`, passes, as `plural-forms` asks for its `one` arm all the same.

### Lists and durations in messages, and named formats for both

`{names, list}` joins a list of strings as the locale joins one ("Ann, Bob, and Cy", "Ann, Bob und Cy"), and `{took, duration}` writes milliseconds in the units the locale writes ("3 min, 5 sec", "3m 5s", "0:03:05"); in MF2, `:list` and `:duration`. Both take named formats: `formats.list` with `max` and `more`, which shows the first items and says the rest with a catalog entry given `{count}` ("grep, sed, and 2 more"), and `formats.duration` with `largest`, `smallest` and `units`. `copy.list` takes a list format's name, and `copy.duration` formats milliseconds in code the same way.

### `duplicate` says each group once, and `lint --fix --unsafe` merges it

A group of entries saying the same words in the same role is one line at the entry to keep, naming the others. `prosebook lint --fix --unsafe` merges each group into that entry (in `extract.shared` where it spans areas), moving a translation only another entry has and rewriting the code that reads the others; a group whose translations differ is left and named.

### `named-format` names every format a placeholder shows as, in one finding

Two named formats that show alike in a locale gave one finding each on every placeholder they match; now one finding names both.

### A name said in other messages: `{app.title, entry}`

A message says an entry of kind `name` as `{app.title, entry}` (MF2's `{app.title :pb:entry}`), in each locale's words, with `{app.title, entry, genitive}` picking a form a translation of the name selects on. It is filled in as the catalog loads, so it compiles to text and native targets write it as text; a missing key, another kind, a missing form or a cycle fails `generate`, and `prosebook rename` renames the references with the entry.

### Dev servers follow edits to `prosebook.config.*`

An edit to the config file restarts Vite's and Astro's dev server. Next, Bun and `generate --watch` regenerate with the new config, and the inspector checks edits with it. Before, the next catalog edit regenerated with the config the server started with, which dropped new lint rules from the schema and new formats from the generated modules.

### `{match}` shows a match as the message writes it

A data rule's pattern matching across a placeholder (`${HOLE}'s`) names it as written, `"{team}’s"`, not as an invisible character and a straight apostrophe, and its finding points at the placeholder in the text. `asWritten(match, context)`, from `prosebook/config`, does the same for a rule written as code.

## prosebook@0.9.0

### `prosebook rename`: a key, or a whole area, renamed everywhere it is written

`prosebook rename cart.checkout pay.button --write` renames the key and the keys under it in the catalog (moving each entry to its new area's file), in every translation, in the lock, so stale translations stay stale, and in every string literal in the code that names it. A read through a prefix moves with a renamed area; one that may reach a renamed key otherwise is named for renaming by hand. A dry run without `--write`.

### Named formats: a number or date format named once in the config, shown the same everywhere

`formats: { number: { price: { style: 'currency', currency: 'EUR' } }, date: { receipt: { dateStyle: 'medium', timeStyle: 'short' } } }` lets a message say `{total, number, price}` (`{$total :number format=price}` in MF2) and code say `copy.number(total, 'price')` or `copy.date(when, 'receipt')`, with the names typed. `formats.locales` shows a format differently in a locale or language. The writing guide lists the formats, and the `named-format` lint warns of a message that writes out a named format's options rather than its name.

### `prosebook diff`: the copy a change makes, for review

`prosebook diff origin/main` lists each entry added, removed, renamed or changed since a git revision, its source as a word diff, the translations it changed, those it left stale or missing, and the lint's findings on the words it wrote. `--format markdown` writes it for a pull request's comment; API.md has a workflow that posts it and keeps it up to date.

### `duplicate`: two entries saying the same words in the same role

A warning on every entry after the first that says what another says, as the same kind on the same surface, naming the one to read instead (or, with `extract.shared`, to move there). Turn it off with `rules: { duplicate: 'off' }`.

### The pseudo-locale pads each message to the length a translation reaches

`⟦Šááṽéé ·⟧`: a short label doubles, as "Save" does in German, and a long sentence grows by a third, so the pseudo-locale finds the layouts that clip a translation.

### Translations are held to their language's punctuation

`quotes` (German „…“, French « », per CLDR, set per locale with `lint.quotes`), `french-spacing` (no-break spaces before `; ! ? :` and inside guillemets), `inverted-marks` (Spanish ¿ and ¡) and `full-width` (，。？！ after Chinese and Japanese text). All but `inverted-marks` are fixed by `prosebook lint --fix`. A lint plugin's `match` may now be a regular expression, and its rules see the whole `catalog`.

### `plural-forms`: a plural writes every form its locale counts in

A Polish translation with only `one` and `other` now fails the lint, naming `few` and `many`, where it used to fall back to `other` and say "5 pliki". So does a German one with no `one` arm. `plural-unused-form` warns of an arm whose form the locale never picks, such as English `zero` (write `=0`) or `few` (write the count, `=4`). MessageFormat 2 messages are read by the variant keys written, not the arms `*` fills in.

## prosebook@0.8.0

### The pseudo-locale stays out of production

A build through `prosebook/vite`, `prosebook/next` or `prosebook/bun` (and Bun's server run with `NODE_ENV=production`) leaves the `pseudo` locale out of `catalog.locales` and ships none of its messages, so a locale switcher built from `copy.locales` no longer offers `en-XA` to users. Dev keeps it, and `generate` still writes its module.

## prosebook@0.7.0

### `plural-count` says each finding once, and passes a ratio's total

The same words in each arm of a select are one finding, and `{used, number} of {window, number} tokens` no longer asks for a plural, since the noun counts a whole.

### `init`'s example entries are comments

The catalog `init` writes shows its example entries as comments to write yours after, so `scan` no longer reports them as unused keys straight away.

### `scan` reads what JSX expressions render, notices and label maps

Both arms of a ternary, a `??` or `||` fallback and a template's words are found in JSX text and readable attributes, as are the text given to `scan.calls` (`toast`, `alert`, `confirm`) and, in components, the values of `scan.properties` (`label`, `title`, `description`, `placeholder`, `header`). `scan()` and `hardcodedText()` in `prosebook/tools` take the scan options as one object.

### `extract` keeps two features' files out of one area

Two files that would share an area, `routes/notifications.tsx` and `components/Notifications.tsx`, each take their folder's name too, and the report says so.

### `extract` writes what type-checks

Inside a component whose `children` are typed `string`, text becomes `{t('…')}` rather than a `<Text>` it can't take, and a value that may be `null` is given `?? ''`, which renders as React rendered the null.

### `args` describes a tag too

`args.link` on a message with `<link>` says what the tag wraps, for the translator's notes in `todo` and `export` and for the key's doc comment, rather than failing.

### `extract` reads a number made text in code as the number

`{c.toLocaleString()} nodes` becomes a plural of `c`, and `frameMs.toFixed(2)` becomes `{frameMs, number, ::.00}`, rather than a string placeholder; and a message that starts with a plural is keyed by its words, not `other`.

### `useCopy()` keeps its identity while the provider renders again

In React and Preact, a `CopyProvider` without `tags` no longer makes every `useCopy()` reader new on each render, so `t` is safe as an effect's dependency until the locale changes.

### A select on `true` and `false` takes a boolean

`{on, select, true {On} other {Off}}` types `on` as `boolean`, so a call site passes `true` rather than the text `'true'` or a stand-in such as `'yes'`.

### A broken entry no longer stops every command

`generate`, `lint`, `scan`, `status` and the dev servers report a broken entry or translation with its fix, leave it out, and carry on with the rest of the catalog; each command still fails while it is broken. An edit, a lint fix or an import is refused only for problems it brings itself.

### `generate` says the files are current

Run after a dev server has regenerated, it says the generated files are current rather than that nothing changed.

### `extract` says nothing of markup with no words beside it

`{icon} {children}` is no sentence, so it no longer warns that `{children}` holds markup.

### `scan` and `extract` leave keys, example values and commands alone

Text in `<Kbd>` and other components named for `<kbd>`, `<code>` and `<pre>`, and an ID such as `us-west-2`, a list of hosts or a shell command, are no longer taken for copy.

### `extract` keeps a label and its hint apart

A label's text followed on the next line by `<span>A sentence…</span>`, which JSX renders with no space between, becomes two entries rather than one message with a tag.

### `extract`'s contexts are drafts, listed until finished

A new entry's context says it is a draft and where extract found the string, and `generate` and `check` warn of every context and argument doc still starting with `TODO`. Placeholders are named for what they hold: `files.length` is `filesCount`, `PREVIEW_EVENTS` is `previewEvents`, `formatBytes(size)` is `size`.

### A `detail` surface, and reasons named once

A state on the new default surface `detail`, a row's detail line, a reading or a count, needs no period. `lint.reasons` holds reasons many exemptions share, which `allow` names (`period: card-detail`), so each is written and reviewed once; a name the config doesn't hold fails.

### `extract` reads a component's `title` as its heading

`title` on a component (`<NavCard title="Billing" />`) is a heading it shows, keyed `-title`, where an element's stays a tooltip; and a name that runs to a sentence is drafted as a description, which its word budget holds.

### A shared area for the words every feature says

`extract: { shared: 'common' }` gives `Cancel`, `Loading…` and other words several features say one entry: `extract` reuses one there from any file and writes text another area holds already there, and the writing guide points at it. Without it, `extract` names each string that is now an entry in several areas.

### `extract` reads the words code picks

`{n === 1 ? 'file' : 'files'}` in a sentence becomes a plural; a ternary or a fallback standing alone becomes an entry per word, and in a readable attribute `t()` in place, as a template attribute becomes `t()` with its values. A sentence that a pick, another message, a lookup, a joined list or a case change would split into fragments is left as it is, with a warning saying how to write it.

### `formatted-by-hand` finds a unit typed after a number

`{hours, number}h` and `{size, number} MB` are found, with the unit format that writes them as the locale does.

### A select arm ICU can't name says how to write it

`{type, select, application/pdf {…}}` fails with the name ICU takes and MF2's quoting, rather than the parser's `EXPECT_SELECT_ARGUMENT_SELECTOR_FRAGMENT`.

### A select's argument can also be printed

`{tool, select, shell {Shell} other {{tool}}}` no longer fails as "used as two different types", and two selects on one argument take the arms of both.

### A select's `null` arm says what an absent value shows

`{role, select, null {} other {, as {role}}}` picks `null` for a value that is `null` or `undefined`, and types `role` as optional, so an optional part of a message needs no stand-in value.

### `extract` names areas and keys in whole words

`GitHubConnect.tsx` is the area `github-connect`, as is any name in `lint.properNouns`, and a key's words keep their apostrophes' letters: `couldnt`, not `couldn`.

### `closed` selects take only their arms

`closed: [mode]` on an entry types `mode` as the arms its select names, `'dark' | 'light'`, so a misspelled or unhandled value is a type error; `other` stays in the message for the runtime and translation tools, and a translation may not select on an arm the source doesn't name.

### A read through a `const` map of keys is seen

`t(STATUS[s])` and `<Text id={KINDS[i].label} />` no longer fail a pruned build or need `prosebook-ignore` where `STATUS` and `KINDS` are `const` maps or lists of keys in the same module: every key they can read is written there.

### `extract` reuses a key only for the same role

The same words as an aria-label, a placeholder and a button are three entries, since each translates on its own; an entry that names no kind or surface is still reused for any.

### `extract` keeps the spaces around a sentence

A `{' '}` before a line break stays in the code, and a literal's own leading or trailing space goes beside the `<Text>`, so `from{' '}<Branch />` no longer renders "frommain".

### `scan` and `check` report reads a pruned build can't see

`t(id)` and `<Text id={id} />` are reported where they are, as the bundler plugins would fail the build on them: a warning from `scan` and `check`, an error under `scan --strict`, and `unseen-read` in a SARIF log.

### `MessageKey` and `Translate` types

`MessageKey` is a key of the registered catalog, for a prop or a map that holds one, and `Translate` is a copy's `t`, for a function handed one.

## prosebook@0.6.0

### Guidelines, and a writing guide for an agent to read before it writes

A lint rule of `type: 'guideline'` is advice no pattern can check. `generate` writes `copy/catalog/WRITING.md` with what each kind and surface is for, the guidelines, and any checked rule marked `guide: true`, and `generate --check` fails once it is stale. Set `guide` to move it, or `false` for none. A guideline whose `on.locale` reads a translation's locale is said in that locale's `todo --prompt` too.

### A server render links the files of the areas it reads, under Bun too

A split `Bun.build` lists each lazy locale's files in the server's catalog, so `createCopy`'s `preload` is handed them as under Vite: in a full-stack build from the page built beside the server, and in a server's own build from the page's build before it.

## prosebook@0.5.0

### A server render links the files of the areas it reads

Under Vite, a split client's lazy locales are listed in the server build's catalog, and `createCopy`'s new `preload` is handed each file the render reads from, once: `preload: (href) => preloadModule(href, { as: 'script' })` under React, so the browser fetches German beside the route's code rather than after it.

### A split build loads a lazy locale's areas in one file per chunk

Areas the bundler puts in one chunk share a file in each lazy locale, so a route reading three areas loads German in one request, not three. Which areas share a chunk is read from the imports under `scan.dirs`, under Vite, Bun and Next alike.

### Bindings for Preact, Vue, Svelte and Solid

`prosebook/preact`, `prosebook/vue`, `prosebook/svelte` and `prosebook/solid` each give the copy to components the framework's way, update what reads a message when the locale changes, and render rich messages as the framework's own elements: Vue's `<Text>` takes tags as slots, and Svelte's as snippets.

### Strict pruning reads `.vue` and `.svelte` files

A build fails on a read whose key it can't see in a Vue template or Svelte markup as it does in a script, and `scan` finds keys there; `.vue` and `.svelte` join `scan.extensions`' defaults.

### `useCopy()` in React reads the registered catalog's keys

`useCopy().t` and the other plain reads are typed by `Register` as `rich` already was, so a misspelled key there is a type error.

### Dates in Rust, Swift and Kotlin

A `{when, date}` or `{when, time}` message now generates native code, with each format taken apart from `Intl` and checked against it as number formats are: a `Date` in Swift and a `java.time.Instant` in Kotlin, shown in the device's time zone, and in Rust a `DateTime` of the clock's fields, made with `DateTime::from_unix(seconds, offset)`.

### Apple plurals in a `.stringsdict`

The `apple` target writes a message with a plural to a `.stringsdict` beside its `.strings` table, each plural a variable with its count as `%lld`, instead of failing `generate`.

### `prosebook export`: a locale's entries as XLIFF 2.0 or JSON, for translation tools

`export <locale> [file]` writes what `todo` lists, or every entry with `--all`, with each entry's context, kind, surface and placeholders as XLIFF notes. `import` takes the tool's XLIFF or JSON back, checked as a reply is: a translation of a source that has changed since the export is left out, and a stale one given back unchanged is accepted once the tool has moved it on from `initial`.

### Every catalog file starts with its schema line

`generate` adds `# yaml-language-server: $schema=./catalog.schema.json` to a catalog file that doesn't start with it, since an editor finds the schema only through that line, and `generate --check` and `check` fail on such a file, saying why. A file that names a schema of its own on its first line keeps it.

### Splitting by area: a lazy route brings its own messages

With `prosebook({ split: true })`, the Vite, Bun and Next integrations ship each area's messages beside the code that reads them, and a lazy locale loads area by area, so a lazy route loads only its own messages and renders in the reader's language from its first frame. A key read before its area loaded is reported through `onError`.

## prosebook@0.4.0

### Android string resources from the same catalog

`native: [{ language: 'android', out: 'android/app/src/main/res', keys: ['android'] }]` makes `generate` write `values/strings.xml` and a `values-<qualifier>/strings.xml` per locale (`values-pt-rBR`, `values-b+sr+Latn`), so the manifest, shortcuts and other XML resources can name `@string/…`. Placeholders are positional (`%1$s`), a plural becomes `<plurals>`, and what Android can't hold (a select, a date, a formatted number, an exact arm such as `=0`, a tag) fails the build with the fix.

### Apple `.strings` tables, Info.plist's included

`native: [{ language: 'apple', out: 'src-tauri/Resources', keys: ['macos'], plist: 'src-tauri/Info.plist' }]` makes `generate` write `<locale>.lproj/InfoPlist.strings` per locale, so permission prompts and the app's name are translated. `macos.ns-camera-usage-description` is `NSCameraUsageDescription`, and a key the plist lacks, or plist text that differs from the source, fails the build. Without `plist`, the table is `Localizable`, with placeholders as `%1$@`.

## prosebook@0.3.0

### MF2 selects on a number as it's shown

Under `.input {$n :number minimumFractionDigits=1}`, 1 shows as "1.0" and matches `other` in English, as MF2 has it; it matched `one`. `:integer` matches the value rounded. A selector's function is written back as it was, `select=exact` included.

### `.match` selects with `:percent`, on the value times 100

### MF2 placeholders are isolated in right-to-left locales

Each is wrapped in Unicode isolation marks, so a Latin name in a Hebrew sentence can't reorder the text around it. `u:dir` picks a placeholder's direction, and `isolate` in the config sets when: `'rtl'` (the default), `'always'`, or `false`.

### A message never throws

A placeholder with no value, or one `Intl` refuses, shows as `{name}` (`{$name}` in MF2) and goes to `console.error`, or to `createCopy`'s new `onError`; it rendered nothing, or threw.

### MF2 options from arguments: `{$price :currency currency=$code}`

An option can take its value from an argument: a currency, unit, time zone, calendar, display or digit count. The argument is typed with the rest, the formatter is built once per value, and `migrate 1` stops at such a message, since MF1 can't say it.

### A `:currency` or `:unit` takes its currency or unit from the `.input` that declared its operand

`.input {$price :currency currency=EUR}` then `{$price :currency fractionDigits=0}` was refused for naming no currency; it is in euros, as MF2 has it.

### The dev inspector under Next.js and Bun

Alt-click a string to open its entry and Alt-right-click to edit it, now in `next dev` with nothing to add to the app, and under Bun's dev server with `inspector()`'s routes spread into `Bun.serve`.

### `acceptedLocales(header)`: an `Accept-Language` header read by weight, for a server's copy

`createCopy(catalog, { locale: acceptedLocales(request.headers.get('accept-language')) })` asks for the request's locales in the order its `q` values rank them, so `de;q=0.1, en;q=0.9` gets English.

### `prosebook/react/server`: `createServerCopy`, one copy per request for React Server Components

`createServerCopy(catalog, () => locales)` returns a reader every server component in a request shares: asked once for the locale, ready when it resolves, and kept per request by React's `cache`.

### `prosebook todo <locale> --prompt` and `prosebook import`: translate with any model, checked

`todo --prompt` prints a locale's missing and stale entries as a prompt: how to reply, the plural forms the locale takes, and what each kind and surface asks for. `import` reads the reply, or `todo`'s YAML filled in by hand, and writes each entry to its file once it passes the catalog's checks, leaving out the ones that fail with their fix.

### `prosebook todo` shows each entry's kind and surface

### `prosebook/next`: Next.js with Turbopack

`withProsebook(nextConfig)` generates in `next dev` and `next build`, regenerates on every catalog edit and swaps the messages in place in the browser, and prunes the build to the messages the code names, failing on a read whose key it can't see.

### `prosebook/bun`: `Bun.build` and Bun's dev server

`prosebook()` in `Bun.build`'s `plugins` prunes the build the same way; `"prosebook/bun"` in bunfig.toml's `[serve.static] plugins` regenerates on catalog edits and swaps the messages in place.

### The Vite plugin's dev hooks and inspector come in through the generated index, so frameworks that render their own HTML, such as TanStack Start, get them too

### Rust, Swift and Kotlin from the same catalog

`native: [{ language: 'rust', out: 'src-tauri/src/copy.rs', keys: ['tray'] }]` makes `generate` write an enum of the locales with a typed member per message, with CLDR's plural rules and number formats taken apart from `Intl`, so a tray, a menu bar or a CLI says what the browser says.

## prosebook@0.2.0

### `plural-count` leaves unit symbols alone: `{rate, number} kbps` is no plural

### `arm-endings` doesn't count an arm that trails off in an ellipsis, as in `Uploading # files…`

### A date skeleton's `j` is the hour as each locale writes it

`{when, date, ::yMMMdjmm}` read "Oct 28, 2026, 5"; it now reads "Oct 28, 2026, 2:05 PM", and "14:05" in German. A date field the formatter would drop, such as `J`, fails the build.

### A build fails on a read whose key it can't see

`prune` is `'strict'` by default: `t(item.key)` or `<Text id={id} />` fails the build instead of showing the key where its message was pruned. Mark a deliberate one `prosebook-ignore`, or set `prune: 'loose'`. `prune: true` is gone.

### The Vite plugin takes a `root` for apps that share one catalog

### Generated TypeScript passes `noUnusedParameters`

### Lint rules scoped by area: `on.area`, and `lint.areas` for severities per area

### A `path` rule under `strict`: `Settings › General`, with `lint.pathSeparator`

### The catalog schema offers the `key: message` shorthand only when no field is required

## prosebook@0.1.0

### A typed copy catalog: YAML entries compiled to plain functions, for React and any JavaScript

### ICU MessageFormat or MessageFormat 2, switchable per catalog, with `prosebook migrate`

### Stale translations marked from the lock, with a word diff of what changed

### `prosebook scan` and `extract` move hardcoded JSX text into the catalog

### In dev, Alt-click a string to open its entry; Alt-right-click edits it on the page

### Lint plugins, rules as data, translation linting, `lint --fix` and SARIF output
