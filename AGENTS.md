# AGENTS.md

Guidance for AI agents working in this repository.

## Commands

```bash
bun run test       # All tests (with the prosebook@dev condition: source, not dist)
bun typecheck      # TypeScript 7, over src and test, with test/types.test.ts's @ts-expect-error checks
bun run lint       # oxlint
bun run format     # oxfmt
bun run fix        # lint + format with autofix
bun run docs       # README, API.md, CONTRIBUTING.md and AGENTS.md held to the writing rules (prosebook lint --docs --strict)
bun run copy       # the text in src held to the same rules, as an app's copy (prosebook lint --strict)
bun run docs:judge # the same docs held to the guidelines by Claude Haiku, on your plan through Claude Code (`claude auth login` once). Commit prosebook.lock.json
bun run judge      # the site's and the Vite example's catalogs held to the guidelines the same way. Commit their copy/lock.json
bun run judge:check # what CI runs: asks no model, and fails on anything the locks hold no verdict for, or a broken guideline that is an error
bun run checks     # check + typecheck + docs + copy + test: any finding of either lint, warnings too, fails it
bun run build      # dist/ with tsdown
bun run cli <cmd>  # the CLI from source, e.g. `bun run cli generate --root examples/vite`
bun run example    # build, then the Vite example's dev server (`tsdown --watch` beside it for live edits)
bun run examples:generate     # build, then `prosebook generate` in every example and the site
bun run examples:smoke <name>  # an example's production build, served and checked (after its `build`)
bun run e2e        # build, then the Vite example's Playwright suite (`bunx playwright install chromium` once)
bun run setup-matrix [--only <starter>:<pm>]  # the packed tarball in fresh starters with npm, pnpm, yarn and bun: init, extract, check, typecheck, build (network; weekly in setup.yml)
bun run size       # the runtime and each binding, minified and gzipped from dist, against budgets (after `build`)
bun run types:oldest # dist's types and test/types.test.ts's expectations on TypeScript 5.0, the peer range's oldest (after `build`)
bun run dev        # build, then the homepage's dev server (site/, Astro), with the copy inspector
bun run site       # build, then the homepage (site/, Astro) into _site/, as Pages deploys it
bun run tegami     # write a changelog entry (.tegami/<slug>.md); config in scripts/tegami.mts
```

Prefer these scripts over ad-hoc commands. Don't prefix them with `bun run` when a bare alias exists
(`bun check`, `bun typecheck`), which are whitelisted for agent use. Before finishing, run `bun run fix`
then `bun run checks`: the linter (type-aware, through `oxlint-tsgolint`), formatter and `tsc` own all
mechanical style rules. Fix the code; don't disable rules. A pre-commit hook runs both on staged files.

Releases are Tegami's: a change that ships gets a `.tegami/<slug>.md` entry (the `changelog` skill), and
`release.yml` turns pending entries into a version PR, then publishes. Never edit `version` in
`package.json` or put a version in a commit title; only that workflow bumps it.

After changing the compiler or the generator, regenerate the examples and the site (`bun run examples:generate`) and
commit their `src/copy/`, so they show the current output; CI fails on an example whose output is stale.

## Structure

One package, ESM-only. Two halves that share only types: the runtime, which ships to browsers and
must stay small and dependency-free (`scripts/size.mts` holds it to budgets in CI), and the tools, which run at build time in Node or Bun.

Runtime (`prosebook`, `prosebook/react`, `prosebook/react/server`, `prosebook/preact`, `prosebook/vue`,
`prosebook/svelte`, `prosebook/solid`):

- `src/runtime/types.ts`: what generated code and the runtime agree on; `Register` for module augmentation;
  `DevHooks`, the globals the Vite plugin sets in dev: `ReadHook`, which the runtime calls on every read
  for the copy inspector (`__PROSEBOOK_READS__` its record), and the `HotHook` set every copy adds itself to, so an edited
  locale's messages are swapped in place. A copy's `version` counts both kinds of change; `useCopy()` follows it.
- `src/runtime/helpers.ts`: the one-letter helpers compiled messages call (`h.n`, `h.p`, …), per locale
  and per copy's `timeZone`, which `dateFormat` puts under a zone a message names itself.
  None throws: `n` and `d` give nothing back for a missing value or one `Intl` refuses, and `e` returns
  the placeholder's fallback and reports why, which `createCopy` hands to `onError` with the key. `l`
  joins a list (`shownItems`: its first `max`, and the compiled `more` message for the rest), `u` writes
  a duration (`durationParts` splits the milliseconds); both are refused, as `n` is, where `Intl` can't.
  `r` says a relative time through the catalog's `relative`, by the copy's clock (`now`), telling `due`
  when it next reads differently; with no `relative` it shows the fallback and says why (`NO_RELATIVE`).
- `src/runtime/relative.ts`: relative times, `relativeTime`, which the generated index imports and puts in the
  catalog's `relative` only where a message or a relative format says one (`saysRelative`, `generate.ts`), so
  an app saying none ships none of it. `relativeOf` picks the unit (the largest the time has a whole one of,
  rounded, a day until 42 hours (`ONE_DAY_UNTIL`), carried to the unit above where rounding reaches it; under the smallest, now; past `date.after`,
  a date) and the next moment it reads otherwise, stepping through the marks where it could: half a unit,
  a unit's length, now and the date. `relativeText` formats it, and `clockOf` is a copy's clock. It keeps
  a number `now` until the copy is first watched (a binding subscribes once hydrated), each public read's `due`
  for `nextChange`, and, with `live`, the soonest unclaimed one waited for while watched, which bumps
  `version`. `clock.ts`: the one timer every wait shares, re-checked when a hidden tab shows.
- `src/runtime/copy.ts`: `createCopy`, `defineCatalog`: lookup, fallback chain, lazy loading, subscribe.
  A copy's layer per locale fills part by part. A catalog that isn't split is one part, `''`; a split
  one (`split`) starts empty and takes each part `addArea` registers, by `split.id` in a registry of
  the module's own, so a part loading after a dev edit ran the index again still reaches its copies. A
  part is some keys of one area, named `area` or `area~n` (`areaOfPart`); the layer's `areas` holds each
  part's name and area, a lazy locale's file the whole area's keys, and a key's report of an area not
  loaded waits for no part of the area at all.
  A server build's catalog may list `areaFiles`, each area's file per lazy locale in the split client,
  which a copy hands to `preload` as it reads each area, once per file, for the page to link.
  Its formatters and collators (`compare`, `collator`) are cached by kind and options as JSON, and by the
  options object itself, so a named format or a constant costs no `JSON.stringify` on a hot path.
  `t`, `rich` and `relative` are reads through the catalog's `relative` clock where it has one, which
  `nextChange` and `at` serve. Every binding's reader (`bindCopy`'s `fresh`) asks `nextChange` right after each
  `t`, `rich` and `relative`, so `<Text>` needs nothing of its own. React and Preact keep the soonest per
  `useCopy()` and wait with `at` in an effect after each render (never on a server); Vue, Solid and Svelte read
  a signal per moment (`freshness`), bumped by `at` then, so only what read the text runs again.
- `src/runtime/locale.ts`: `negotiate`, `chainOf`, `preferredLocales`, `acceptedLocales` for servers, and `dirOf`, a
  locale's direction from `Intl.Locale`'s likely script, or from the tag's own subtags where Hermes has no `Intl.Locale`.
- `src/runtime/routes.ts`: `localeRoutes`, a locale in the URL's path, for any router: `split` (the locale and the path a
  router matches), `path` (the page in another locale), `alternates` (for `hreflang`) and `redirect` (where a server sends a
  request, by `negotiate`). A URL is read with one expression (`PARTS`), not `URL`, so a path comes back a path and a whole
  URL whole; `read` keeps the path after the prefix as written, so `/de` becomes `/fr`, not `/fr/`. Nothing imports it but
  the app, so it costs an app that reads no URL nothing.
- `src/runtime/formats.ts`: the named formats (`formats` in the config) and `formatIn`, a format's options in a
  locale, its own over its parents' over the default. The tools read messages through it, and the generated index
  ships the table as the catalog's `formats`, which `copy.number`, `copy.date`, `copy.list`, `copy.duration` and
  `copy.relative` take names from (a relative format's units, rounding, `now` entry and `date`, read in `relative.ts`); `Register`'s `formats` names them for the types. A list's `separator` joins its items with that alone (`joinList`, `helpers.ts`), and
  every list leaves out empty items, `null` and `false` (`shownItems`). Lists and durations have options of
  prosebook's own beside `Intl`'s. A list has `max` and `more` (the entry saying the rest, which `moreKeys`
  keeps in builds), a duration `largest`, `smallest`, `units` and `fractionalDigits`, which `durationParts`
  reads, the fraction a unit of its own after the seconds (tenths of one, say), so `units` counts it; it
  hands back the `Intl` options a duration adds (`display`): 0 shown in the smallest unit, and
  `milliseconds: 'numeric'`, which is how `Intl.DurationFormat` writes them as the seconds' fraction, with
  its `fractionalDigits` unset, so it trims the zeros, except in digital, a clock keeping its width.
  A number format's `steps` are options over its own from a size up; `stepOf` picks one by the size as
  shown, rounding through a plain `en` formatter of the step's resolved rounding, so 9.996 carries into
  the step from 10 (a compact one compares the raw size). `h.n`, `copy.number` and the guide's samples
  go through it, by `numberLadder` (`ladder.ts`, which the generated index imports and puts in the catalog's `ladder`
  only where a number format has one, `runtimeParts` in `generate.ts`, as it does `relativeTime`), which first puts a number with a `ladder` in its unit, the largest it has one whole of
  (each `per` of the one before), moved up while the number as shown reaches the next, its rungs' options (the format's,
  `style: 'unit'`, the unit's own) built once per format, so the formatter caches keep them; `beyondWhat` names either in
  a refusal. The `named-format` lint and `formattedInCode` never take a stepped or laddered format as a twin,
  MF2's `.match` on one is refused (plural rules take one set of options), and so are native targets.
  `Formatters` are the app's own formats, as code, from the module the config's `formatters` names:
  `withFormatters` (`config.ts`, run by `loadConfig`) imports it and puts each in `formats` as
  `{ formatter: name }`, so every tool reads it as a named format, and `h.n`, `h.d`, `copy.number` and
  `copy.date` call it by that name (`formatWith`) from the catalog's `formatters`, which the generated
  index imports (`formattersSpecifier`; a virtual split index by its path). `beyondOptions` (`icu.ts`)
  is a format that steps or a formatter, which the lint, the scan, `.match` and native targets pass by
  or refuse. `resolveConfig` alone, being synchronous, leaves the module unread.
- `src/react/index.tsx`: `CopyProvider`, `useCopy`, `useLocale`, `Text`, on React 18 too: `useContext` and
  `.Provider`, which the lint allows in that file alone. `test/react18/render.ts` renders it on the repo's `react-18`. `server.ts`: `createServerCopy`,
  a copy per request through React's `cache`, for server components, its `rich` keyed as `useCopy()`'s (`nodes.tsx`,
  which both share). It's an entry of its own because the server build of React refuses the context `index.tsx` makes as it loads,
  so nothing there may import it.
- `src/runtime/bind.ts`: what every framework binding shares. `bindCopy` is a copy read through the
  framework's reactivity: `track` on every read, the provider's tags under each rich read's own, `tag` for
  what a tag renderer becomes, `whole` for what a rich read returns and `fresh` for when a read's relative
  time next changes (`freshness`: a framework signal per moment, made on first read, gone once bumped, no
  timer where there is no `document`, and a `stop` canceling every wait, which Vue and Solid call as their
  provider goes, since their signals wait from the start). Also `<Text>`'s prop types.
- `src/preact/index.ts`, `src/vue/index.ts`, `src/solid/index.ts`, `src/svelte/index.ts`: one binding
  each, written without JSX or a framework compiler. React and Preact rebuild the reader per version;
  Vue tracks a ref, Solid a signal, Svelte a `createSubscriber`. Vue's `<Text>` takes tags as slots;
  Svelte's tags are snippets, so a rich read returns `{ snippet, chunks }` parts and `Text.svelte`, which
  ships as source for the app's Svelte compiler (tsdown copies it and its `.d.ts`), renders them. It
  imports `prosebook/svelte` by name, and its types name prosebook by package, as they ship beside it.

Tools (`prosebook/tools`, `prosebook/playground`, `prosebook/test`, `prosebook/config`, `prosebook/vite`, `prosebook/next`, `prosebook/webpack`, `prosebook/metro`, `prosebook/bun`,
`prosebook/astro`, `prosebook/ai`, `prosebook/prose`, `prosebook/subscription`, `prosebook/cloud`, the CLI):

- `src/tools/config.ts`: the config, its defaults and loading, and which rule runs at what severity.
  `catalog: false` resolves to `inCode`, refusing the options only a catalog reads (`CATALOG_ONLY`).
  `checkedFormats` holds each named format to a name a message can say and to options `Intl` reads.
  `loadConfig` imports a config file, and the formatters module, anew once it changed (a query for Node, `require.cache` for Bun),
  so a dev server reloading it gets the edit; the modules it imports stay as first loaded.
  `voice.ts`: `VOICE`, the built-in `voice` plugin against the habits of generated copy, on only for an
  English source. It holds guidelines the judge weighs, and checks for the habits a pattern finds reliably (`pointing`,
  `of-its-own`, `semicolons`, `colon-clause`, `figurative-verbs`, `fronted-modifier`, `tagline`, `unfinished-work`), all but `colon-clause`,
  `fronted-modifier` and `tagline` read in the context too (`context: true`), and those but `unfinished-work` off in the docs (`DOCS_OFF`, `config.ts`). Each guideline is advice in full sentences, what to write and then an example, as writers copy the manner too. The tones, kinds and surfaces in
  `presets.ts` and the guide's own sentences keep to these rules, as agents copy them, and so do the repo's docs and the
  tools' own messages, which `bun run docs` and `bun run copy` hold to them with `--strict`. `pointing` and `unfinished-work` pass what double
  quotes hold (`QUOTED`), a word mentioned, and `colon-clause` a list (`isList`), its items' brackets left out.
  `presets.ts`: kinds, surfaces, the strict preset's word lists, and `PRESETS`, what the config's
  `extends` names: each a `Preset`, a tone (`doc`, `formality`, `examples`, the same six moments in every
  tone) and lint rules and words, its plugins data rules. `presetsOf` (`config.ts`) flattens a list, each
  preset after those it extends, once; `toneOf` and `lintOf` merge them, and a preset's severity is
  `atLeast` the one under it (`off` turns a rule off). `tone.areas` gives an area a preset: `presetAreas`
  puts its severities in `lint.areas`, and the rules of a plugin only an area's preset adds are off
  elsewhere. `toneIn` is an entry's tone, which the guide, `todo --prompt` and the judge's `notes` say.
  Its `formality` is a table by locale, `*` for the rest (`formalityIn`); `FORMS` holds each language's
  forms of `you`, said by `addressIn`, and the words only one form says, which the `formality` rule
  (`lint.ts`) finds, holding a locale with no form set to the one most of its entries take (`usualForm`).
- `src/tools/catalog.ts`: loads and checks YAML; every problem is a `Problem` with its file, key and a fix.
  `partial` leaves out each broken entry and translation instead of throwing, which the CLI and the dev
  servers load with, so one entry being edited doesn't stop the rest; builds stay strict. A key written twice
  in a mapping is an error naming both lines, its second left out, not the whole file (`readYaml`). An edit,
  fix or import is checked for the errors it brings (`checkEdit` in `entry.ts`), not those already there.
  `entryLocator` finds an entry's line, reading each file once. `attachMore` sets what each list's format says itself
  (`Said`: `more`, given `{count}`, and `separator`) and each relative time's `now` (given `{tense}`), each either text, read in the
  catalog's syntax in the locale read, or the entry `{ entry }` names, in that locale or its nearest parent, so the compiler
  inlines it, given the message's own values, and no integration resolves one key from another. A string that is an entry's
  key is refused with the fix, as `more` and `now` took keys before. What it says may hold tags, which join the message's (`SAID`), and
  `h.l` and `h.r` return parts where it holds an element (`textOr`, `helpers.ts`), which `copy.list` and `copy.relative` flatten.
  `formatsCode` (`generate.ts`) ships the formats with each such text compiled, for `copy.list` and `copy.relative`, which
  read an `{ entry }` by key. `resolveEntries` does the same for
  `{app.title, entry}`: each reference's `text`, the name in the locale read at the arm its form picks,
  a name being text and selects alone, so a translation of one may add a select the source lacks.
- `src/tools/icu.ts`: reading ICU ASTs: argument types, tags, number and date options. Parsed without a
  locale, so `parseMessage` reads a skeleton's `j` itself, as an hour `Intl` gives the locale's cycle.
  It also reads a style naming a format of the config's as that format's options in the locale read, a
  `NamedStyle`, which the compiler and the native targets read as a skeleton, and the writers by its `named`.
  Argument types are TypeScript text. A select's is its arms and `(string & {})` (`OPEN`), closed by the
  entry's `closed`, a boolean for `true`/`false` arms, and `| null | undefined` with a `null` arm, which
  the runtime's `h.s` picks for an absent value; `unionOf` merges two uses of one argument. `{x, list}`,
  `{x, duration}` and `{x, relative}` are prosebook's, not ICU's: `standIns` writes each as a plain placeholder before
  formatjs reads the message, past ICU's quotes as formatjs reads them (a quote opens only before `{ } < >`, and `#`
  directly in a plural's arm), and `withExtensions` puts back an `ExtensionElement`
  (`LIST`, `DURATION`, `RELATIVE`, type numbers past formatjs's, found with `extensionOf`, named by `kindOf`;
  `extensionFormat` reads a named one, a relative format's `date` as that date format's options). Code that doesn't know
  them passes them by, so every writer and target checks for them first: the MF1 and MF2 writers,
  the compiler, and the native targets, which refuse them. `{app.title, entry}` (`ENTRY`, `entryOf`)
  reads the same way, a key in the argument's place, and only the writers keep it, as the compiler, the
  lint's `readings`, the pseudo-locale and the native targets read the message through `inlined`,
  each reference its `text`.
- `src/tools/mf2.ts`: MessageFormat 2 read into the same element tree, and the tree written as MF2. `.match`
  becomes nested plural and select elements built per locale so the runtime picks MF2's variant; keep
  `matchTree`'s ranking in step with the spec. An option an argument gives (`currency=$code`, those in
  `FROM_ARGUMENT`) rides on the element's style as `args`, by `Intl` option (`optionArgsOf` in
  `icu.ts`), which types the argument and which the compiler passes to `h.n`/`h.d` beside the hoisted
  options. A number selector other than a bare `:number` rides on its plural element as `selection`
  (`selectionOf`), which holds the `Intl.PluralRules` options that make it select as formatted, and `:integer`'s
  rounding or `:percent`'s scale, with its function to write back. Each placeholder carries its
  `placeholder` (`placeholderOf`): its `{$name}` fallback and, per `isolate` and `u:dir`, the marks
  isolating it, as the reference `messageformat` package decides. `format=` on `:number`, `:date`,
  `:time` and `:datetime` names a format of the config's, resolved as the function is read (`named`),
  inherited through `.input`, and whole, so no other option may stand beside it but `select`.
  `:pb:entry`, namespaced as the spec asks of a function of an implementation's own, takes its key as
  a literal operand. The writer leaves bare a placeholder of a selector's argument that formats as the selector does
  (`formatting`), writes a plain one beside a number selector as `:string`, and sorts a number selector's keys, so
  writing what was read gives the same text. `mf1.ts`: the tree written as MF1,
  which refuses options from arguments; `escape` quotes each run of special characters once and doubles an apostrophe only
  where ICU would read it as opening a quote, which `scanned.ts` shares. A date with no MF1 style of its own (`:date`)
  is written as its skeleton, as MF1's styles are `Intl`'s `dateStyle`, which MF2's lengths match only in part. `syntax.ts`: the one
  switch between them (`messageFormat` in the config). `migrate.ts`: `prosebook migrate`, which renders
  each message both ways before writing.
- `src/tools/native/`: the Rust, Swift and Kotlin files `generate` writes for the config's `native`
  targets (`index.ts`). `model.ts` reads the catalog into a tree per message and locale, every fallback
  resolved, which `rust.ts`, `swift.ts` and `kotlin.ts` write out; a message one can't write is a
  `Problem` with the fix. `plurals.ts` compiles CLDR's rules (`cldr-core`, kept on the major the
  ICU in Node and Bun is built from, so they agree with `Intl.PluralRules`). `number.ts` takes an
  `Intl.NumberFormat` apart and checks the parts against it; `formatNumber` and `roundDigits` are
  the algorithm every target writes out, rounding the shortest decimal as `Intl` does, so keep them
  in step. `date.ts` takes an `Intl.DateTimeFormat` apart the same way, into text and fields (a
  padded number, an hour on the locale's clock, or a name from a table, a day period per hour where
  it isn't AM and PM), checked on dates covering every month, weekday and hour; `formatDate` is the
  reference and `pieceExpr` the field arithmetic Rust, Swift and Kotlin share. A target reads the
  date's fields in the device's time zone (Swift's `Calendar`, Kotlin's `ZoneId`), and Rust, whose
  standard library has none, takes a `DateTime` of the clock's fields, made by `from_unix` with the
  offset. A time zone name, a time zone of the message's own or a calendar other than the Gregorian
  is refused. `android.ts` writes Android's string resources, a `values*/<name>.xml` per locale under
  the `res` folder `out` names, straight from the ICU tree (with `wordsFor` and `foundIn` from the
  model): Android formats with `String.format` and selects plurals itself, so it takes text, `{name}`
  as `%N$s`, and one cardinal plural as `<plurals>`, and refuses the rest. `apple.ts` writes
  `.strings` tables, a `<locale>.lproj/<name>.strings` per locale (plain `.strings`, since only
  Xcode compiles a String Catalog), with `%N$@`, and a message with a plural in a `.stringsdict` of
  the same name, each plural a variable of its format with its count `%N$lld`; with `plist` it is
  `InfoPlist`, its keys spelling the plist's case-insensitively and its source checked against the
  plist's text. Both write through `printf.ts`, the format-string walk they share, which also holds
  `checkPlural`: what a platform's plurals pick on (one cardinal count, no offset, no `=N`). `test/native.test.ts` compiles
  each target with any toolchain on the PATH (aapt2 from `ANDROID_HOME` too) and compares its output
  with the runtime's; nothing here runs the `.strings` files on a Mac.
- `src/tools/compile.ts`: ICU AST to JavaScript. Keep its output in step with `runtime/helpers.ts`, and raise
  `RUNTIME` (`copy.ts`), which every generated index names and `defineCatalog` checks, when it needs what an older
  runtime lacks; raise `OLDEST` only when the runtime stops reading older output.
  Every placeholder reads `h` for its fallback (`a.name ?? h.e("{name}")`), so only a message with no
  placeholder and no tag is a plain string; the repo's tsconfig turns `noUnusedParameters` on over the
  example's output, which keeps that so.
- `src/tools/generate.ts`: the files `generate` writes, the catalog's own included where one lacks its
  first line, `SCHEMA_LINE` (`catalog.ts`), so `--check` fails there. Each module opens with `UNLINTED`, the
  comments that keep linters and formatters off it, and puts `// prettier-ignore` (`verbatim`, `compile.ts`) before each
  statement, since oxfmt, Prettier and `bun fmt` skip no whole JavaScript file; a new top-level statement needs one too.
  The guide sits in a `prettier-ignore` range, and each native target carries its language's own. `guide.ts`: the writing guide
  `generate` writes (`guide`, `WRITING.md` in the catalog folder) for whoever writes next: only what
  the lint can't check, the kinds' and surfaces' docs, the named formats and the rules marked `guide`, which every
  `guideline` (a data rule with no check) is. Keep it short; what a rule checks, its finding says. Its format samples are
  the runtime's `Intl`, which Bun and Node write differently, so `render` keeps the guide on disk (`keptGuide`) where only
  the samples differ and the hash of what decides them (`samplesFrom`, a comment in the Formats section) holds. `lock.ts`: stale translations and the source texts
  they were made from; `diff.ts`: the word diff that shows what changed. `todo.ts`: `prosebook todo`,
  and with `--prompt` the prompt for a model, which says the rules marked `guide` that read the
  locale and some entry in it (`applies`, as the lint decides). `import` (`importTranslations` in `entry.ts`)
  checks the reply, whoever asked the model. `translate.ts`: `prosebook translate`, which asks the config's
  `translate.model` (a `Translator`: an `id` and `translate({ prompt, locale })`): `translateLocale` takes the wanted keys
  a batch at a time, hands the model `todoOf`'s prompt for those keys alone (`only`), reads the reply with
  `importTranslations`, runs `generate` so what was written is no longer stale and a stale one given back unchanged is
  accepted, and asks again of the keys that didn't land, with the problems said (`retryNote`), up to `attempts` times.
  Batches run one after another, since each writes the locale's files, so a run cut short keeps every batch before; a
  request that fails leaves its batch (`failures`) and the next is asked, until `STOP_AFTER` fail in a row or the `signal` aborts. `exchange.ts`: `prosebook export`,
  the same entries as XLIFF 2.0 or JSON for translation tools, and `readReturned`, which reads every
  format `import` takes (todo's YAML, JSON, XLIFF, through a small XML reader of its own). Messages
  travel as their ICU or MF2 text, never as XLIFF inline codes; a unit's `state` says whether someone
  looked at it, and its source must still be the catalog's.
- `src/tools/lint.ts`: writing rules. The core rules are a `Record<string, CheckRule>` written as a
  plugin's are; each carries its severity under `recommended` and `strict`, and `lint.plugins` adds
  more as `<plugin>/<rule>`, as code or as data (`existence`, `substitution`, …), which
  `compileRule` turns into code and checks when the config loads. The core word and case rules use
  the same matchers (`listed`, `outOfCase`) as the data rules; the format rules (`plural-count`,
  `arm-endings`, …) walk the locale's `ast`, which MF2 is read into too. Every translation is linted
  by the rules whose `on.locale` reads it; unset is the source only, since most rules are English.
  `on.area` scopes a rule to areas, and `lint.areas` sets severities per area (`severityOf`); there and in
  `lint.rules`, `<plugin>/*` sets every rule of a plugin, a rule's own name winning (`severityIn`).
  A rule with `context: true` also reads the entry's `context`, as one literal in the source, after the
  locales; its findings say `in the context,` and carry no `at` or `fix`, which point into the message.
  `places.ts` finds a finding's match again in the written text, which readings lose: in the
  literals (`literalsIn`), or, for a string taking in a `HOLE`, in the whole text with `HOLE` as any
  placeholder's syntax (`WRITTEN_HOLE`). `asWritten` gives the text found, which `{match}` shows.
  `plural-forms` asks for the forms counts from the entry's `min` (0 unset) reach, and `plural-one` finds a
  `one` arm saying what `other` says only where the words after the count (`countedWords`) have a singular.
  `plural-forms` and `plural-unused-form` (`eachPlural`) read the forms from `Intl.PluralRules`, and an MF2 plural's `categories` (set by
  `matchTree`, `categoriesOf` in `icu.ts`), since its tree arms every form once `*` is written, and none in a locale
  `knowsPlurals` refuses: there `Intl` gives the machine's default locale's rules. The
  punctuation rules (`quotes`, `french-spacing`, `inverted-marks`, `full-width`) are per language,
  `quotes` through `lint.quotes` over `DEFAULT_QUOTES` (`presets.ts`); they match with regular
  expressions, which a `Report` may give as its `match`, its `fix` expanded from the match's groups.
  `duplicate` compares entries through the context's `catalog`, which `lint` takes apart from the
  messages it lints, so the inspector's one entry is still held to the rest; its groups are
  `duplicates.ts`'s (entries with no kind or surface one role only where their translations `agree`), and each finding carries its group (`Report.group`), which the CLI's text says once. `named-format` compares
  what each formatter resolves to in the locale with each named format's, so it finds only true twins. No-break spaces are
  written as escapes (`NBSP`, `NARROW_NBSP`), never as the characters, which no editor shows.
  `scan.ts`: hardcoded text, key references, `formattedInCode`, and `unseenReads`. Each file is parsed once for them
  (`programOf`), a `.js` one as JSX (`langOf`, which every parse of source shares) and taken as a component where it holds
  JSX; `scan` names the files the parser stopped in (`unparsed`). `formattedInCode`
  finds `toLocale*String` calls, `Intl` formatters, a `.format(n, 'day')` picking a relative time's unit
  (`RELATIVE_UNIT`), a component's items joined as text (`isSeparator`: `', '`, `' · '`, a mark with space around it; the
  receiver of a `.filter(Boolean)` is what `copy.list` takes, `listedNode`), its numbers rounded as text or given a unit (`shownNumber`: `toFixed`,
  `toPrecision`, a value before one of `UNITS` in a template, JSX or `+`, not in a style, an attribute no person reads, before a
  CSS unit or turned back into a number), and its `localeCompare` or `Intl.Collator` with no locale
  (`noLocale`), past ids and ISO times (`isRawString`, by the name's last word), and names the
  copy's method to read, with a named format whose options resolve as the written ones do, and passes by a formatter
  only asked its `resolvedOptions()`. `unscanned` leaves out the generated modules and the formatters module. `scan.ignore` keeps either check, by its name (`SCAN_CHECKS`), or `*` both, out of
  paths and globs, matched with `path.matchesGlob` against the file's path from the root, a folder's covering what's under it. Hardcoded text is JSX's, what its
  expressions render (`shownLiterals`: ternary arms, fallbacks, templates), what `scan.calls` are given
  in any script (`new` and `super(...)` too, the classes extending one named counting as named, `classesIn`; a name a
  `RegExp` matches, `namedIn`; text `scan.developerText` opens, `[React] …`, being a developer's), never a call `scan.skipCalls` names, nor anything inside one, `scan.scriptProperties`' values in any
  script and `scan.properties`' in components, and elsewhere in a record with a key `LABEL_SIBLINGS` names (`url`, `icon`,
  `items`, `value`, …), a component's props `scan.componentAttributes` names (not an HTML element's, nor `I18N_ELEMENT`'s;
  a prop named `text` marked `attribute`, as `where: 'text'` is JSX's text, `isText`), a call's, property's or prop's
  lowercase string with no space being a code
  (`IDENTIFIER`, `CAMEL`, and a call's `CONSTANT`), an options object's property naming no text read only as a phrase
  (`PHRASE`), each place reported once, none of it in tests or stories, their helpers and folders, mocks, tools'
  configs or lint rules (`NOT_APP`, by path). A call is named by its whole name, or its root one level down (`toast.error`,
  not `toast.classList.replace`), `window.`, `globalThis.` and `self.` read past (`GLOBALS`). An element's run of text, values (`isRunValue`: `{name}`, or `pickOf`'s
  ternary between two strings) and inline elements (`isInline`, shared with `extract`; a self-closing `<br />` or
  component between words, `isSlot`, an empty tag) is one string, ended where `startsBlock` says JSX renders a new block,
  each value a template's hole and each element a tag (`TAG`, which `messageOf` keeps as the message's), as `jsxText` renders it, with `decodeEntities`, since oxc leaves `&nbsp;`
  as written; `extract` reads JSX text through the same `jsxText`. `looksLikeCode` keeps IDs, hosts,
  commands and utility classes (`isClassList`) out, `CLASS_CALLS` and `CLASS_ATTRIBUTES` what builds
  classes, and `isNonProse` `<kbd>` and `<Kbd>`. `unseenReads`: reads whose key a pruned build
  can't see, found by name (`t`, `rich`, their destructured aliases, `<Text>` from any binding); a read
  through a module's `const` map of keys (`keyMapsIn`), or a `const` holding one, counts as seen, a key being a literal or
  prosebook's `key('a.b')` (`marks`, by the name it is imported as); so does a read under a `has` check of the same key
  and receiver (`guardsOf`: an `if`, a `?:`, `&&`, `||`, and an `if (!has(k)) return` before it, `exits`), since `has` is
  false where the build dropped the message. A `.vue`, `.svelte`
  or `.astro` file is read as its script blocks, Astro's frontmatter and the expressions in its markup,
  each parsed apart at its offset, so lines and `prosebook-ignore` hold (Astro's as TSX, since its
  expressions hold markup); Vite reads such a file whole, not the parts its compiler splits off.
  A `prosebook-allow <rule>: <why>` comment on a hardcoded string's line or the one above is its `allow`.
  `scanned.ts`: that text as entries (`Message.places`), for `catalog: false` (`inCode`, which `loadCatalog`
  refuses and the CLI's catalog commands too) and `scan --lint`: one per distinct words and set of exemptions,
  keyed by its words, a template's holes as placeholders (`messageOf`: each parsed, named for the value it
  shows past formatting calls, `nameOf`; a `pickOf` ternary a plural where it tests a count against 1,
  `countOf`, else a select); linted each apart (no `duplicate`), its findings
  said at every place, with no fix. `roleOf` guesses a kind and surface from the place: the elements
  `scan` records around JSX text (`Hardcoded.inside`, the nearest past `INLINE` ones deciding), the
  attribute (`label=` its element's role first, `elementRole`), the property or the call; `roleIn` keeps what the config defines and drops a guess naming
  a kind or surface `scan.roles` turns off. Words in two roles are two entries, approved as one. Text in
  code has no area: `severityOf` reads `lint.guessed` for it where its role was guessed, never `lint.areas`.
  `docs.ts`: the prose of the docs, Markdown, as the same entries (`via: 'doc'`, `where` its block), which the CLI's
  `entriesOf` reads in place of the copy's under `--docs` (`docsConfig`: the paths named, or the config's `docs`), for
  `lint`, `judge` and `approve`, never `check`; a file named that isn't there is a `PathsError`, which the CLI says as
  errors. Without `--docs`, `lint` and `judge` take paths as a scope (`scoped`, `inScope` in `cli.ts`): everything is
  read and linted, and only the findings in those files kept, `judgeCatalog`'s `only` asking of those entries alone. Their verdicts are the lock's `docs`, apart from `judged`, since a run
  keeps only the verdicts of what it read (`lockFor`, `writeVerdicts`); `approve` drops approvals of words gone
  wherever every entry is placed, in code or the docs. A reader of its own, not CommonMark's: enough of the blocks to find where each
  piece of prose starts (`blocks`, a list item's or a quote's lines read again as blocks), each piece's inline Markdown
  taken to its words by `proseOf`, code spans and URLs kept for `docMessageOf` (`scanned.ts`) to make placeholders.
  `fixDocs` is `lint --docs --fix`: each edit of a safe fix, taken to whole words of the ICU text (`proseEdit`), found in its
  block's Markdown with code spans, link targets, tags and escapes masked (`NOT_PROSE`), widened by the words around it
  until it stands once (`placed`), else, where the phrase stands as often as the message says it, the nth (`ProseEdit.nth`),
  else skipped and counted. Places go last first and a message's edits in order (`proseEdits`), so no column goes
  stale; the context passes emphasis, escapes and brackets, and a table cell or list item is its own block. A rule's `on.docs` reads a doc's untyped prose beside the kinds
  it names (`voice/colon-clause`'s).
  A comment above a block asks of it (`prosebook-ignore`, `ALLOW_COMMENT`), in MDX `{/* … */}` (`MDX_COMMENT`);
  `severityOf` reads `lint.docs` for them. Raw HTML (`RAW_BLOCK`) runs to its closing tag and an MDX import or export
  while a bracket is open (`bracketsIn`), past blank lines; a container's fence (`CONTAINER`) gives its title as a heading. `pseudo.ts`: accents, doubled vowels and padding to the length a translation
  reaches (`GROWTH`, by length), which the Android test reads in its pseudo-locale.
- `src/tools/sarif.ts`: findings as a SARIF 2.1.0 log, for `--format sarif` on `lint`, `scan`, `status`
  and `check`. The CLI adds results beside its text, which goes to stderr then, and gives each a line.
- `src/tools/extract.ts`: `prosebook extract`: runs of JSX text to catalog entries, `<Text>` and `t()`. Its
  tests render a component before and after and compare the HTML; keep them passing. It refuses a run
  rather than write a fragment (a pick in code beside words, `splicedText`'s placeholders), reuses a key
  only for the same role, and fills `extract.shared`. Its contexts are `TODO:` drafts, which
  `loadCatalog` warns of until rewritten. A server component (`async`, or in a Next project's `app` folder in a file
  with no `"use client"`, `serverSide`) reads `t` and `rich` from the app's own `createServerCopy` reader, the first
  module exporting one (`SERVER_READER`), and is made `async` to await it (`serverCall`); with no reader it's left.
- `src/tools/types.ts`: what kind of value a JSX expression holds and whether it may be null, and what
  a component takes as `children`, from the project's own TypeScript (`installedTypescript`, found from the root, else
  prosebook's): 7's `async` API (`unstable/async` in 7.0, tested against the repo's `typescript-7.1` too; an optional peer, whose `TypeFlags` are numbered unlike TypeScript 5's), or
  5's and 6's compiler API (`classicOracle`, a program per tsconfig, typed against the repo's `typescript-5`), or, without
  either, the expression's syntax. Not `sync`: under Bun on Linux and macOS it throws, and CI runs there. A union
  of strings and numbers is `mixed` (`kindOfUnion`), which `extract` gives as `String(x)`.
- `src/tools/bundle.ts`: what the bundler integrations share: `keeper`, the unseen reads that are a
  copy's and the error they fail a build with, `scanSources` for bundlers that load a locale before
  the code reading it, the pruned locale module, the catalog watcher (`watchCatalog`, which loads the
  config again when its file or the formatters module changes, for the CLI's `--watch`, Next and Bun), and the dev code appended to the
  generated modules (`hotLocale`, `HOT_INDEX`, `HOT_SET`, `notifyingLocale`; `recordReads`, in `deictic/register.ts`).
  A build writes nothing in the project (`buildGenerated`: `render`, strict, never `writeFiles`), so a
  checkout stays as committed whichever runtime builds it; only caches under `node_modules/.prosebook`.
  It serves every generated module from memory (`generatedModule` where unpruned), the files on disk only
  resolved, and fails on one missing with the fix. It leaves the pseudo-locale out (`withoutPseudo`) and loads `buildIndex` in place of the
  generated index, which lists every locale `generated` holds; the split index and areas read the same.
  Metro alone still generates as its config loads, since it reads the same config to serve and to bundle.
  `browserKept` is what a build for the browser keeps, less the keys the `serverOnly` option names, which each
  integration applies to its browser side alone (Vite's environment, Bun's `side`, webpack's target, Next's rules per side);
  `lazyAreas` leaves out an area whose every key is a server's, so no module in the browser imports it.
  And splitting, which every integration shares: `splitIndex`, `areaModule` (a part's module, its build
  `inline` given by each bundler: Vite's placeholders, Bun's and Next's pruned code), `partsNamed`,
  `importingAreas`, each writing imports through `Specifiers`: `VIRTUAL` for Vite's and Bun's virtual
  modules, `fileSpecifiers` for Next's area files. A part's module awaits `addArea` only where a locale
  loads lazily. A module that awaits makes each importer wait too, and Rollup keeps such modules out of
  the chunks it would merge them into. In a build `chunks.ts`'s `splitPlan` reads ahead of the build,
  from the imports under `scan.dirs`, relative or through the app's own aliases (`aliasesOf`:
  `imports` in `package.json`, `paths` in `tsconfig.json`), what the entries load, the app's own and
  each dynamic import, less what loads once already in memory, as Rollup chunks them. From that come
  the `Groups` of areas a lazy locale's file is per, each led by its first area, and the `Parts`, each
  area's keys by the entries loading them. A wrong guess costs a request or a part loaded early, never
  a message, as every module imports the part of each key it names.
- `src/vite.ts`: regenerate on change, prune in builds. The plugin's `transform` runs `pre`, so keys and reads are found in
  the source as written (JSX, lines, `prosebook-ignore`); `prune: 'strict'`, the default, fails in `buildEnd` on a read
  `unseenReads` reports. `root` names the config's folder for apps that share a catalog. In dev an edit to the config file
  restarts the server, as Vite does for its own, except beside the Astro integration's plugin (`ASTRO_PLUGIN`): `astro.ts`
  names the files to Astro (`addWatchFile`), whose restart does more than Vite's. An edit to the formatters module loads the
  config again and regenerates, without a restart, in Astro too. The plugin's `hotUpdate`, ordered first, takes the catalog's
  files, the lock and the guide from the plugins after it, leaving them only the modules that hold one: `@tailwindcss/vite`
  watches every file it scans and reloads the page for a change no module holds. In dev the plugin makes the generated modules accept
  their own updates (the index reloads only when the locales change), and the index, in the browser, imports
  `virtual:prosebook/dev` first, which holds the dev hooks, the record of reads and, where the inspector is on, deictic's
  client, which deictic's plugin imports only from JSX modules (a Vue or Svelte page has none). The import loads the client before
  any copy, in frameworks that write their own HTML too. `prosebook()` returns the plugin and, where deictic is installed, a promise of
  deictic's Vite plugin with the copy inspector (`copyInspector`, `added`), which Vite awaits and merges into an app's own
  deictic. With `split`, in a build for the browser only, the index is loaded as a catalog with no messages, each module
  naming an area's keys gets `import "virtual:prosebook/area/<part>"` appended for the part of each (imports run first
  wherever they sit, so no line moves), and the part's module calls `addArea` with its messages, in a build as placeholders
  filled with the part's keys in `renderChunk`, its lazy locales `virtual:prosebook/area/<group>/<locale>`, the group's file,
  the plan read in `buildStart`. Dev doesn't split, as `splitting` needs `building`. The generated modules load whole, with
  their hot updates. A split client build writes each area's file per lazy locale to
  `node_modules/.prosebook/area-files.json` in `generateBundle`, and the server build after it loads the index with them as
  its catalog's `areaFiles`. `src/cli.ts`: the `prosebook` command. `configAt` gives `lint` and `scan` a project with no
  config file and no catalog as the text in the code, strict, from `src` or the project's root, and prints a line about the choice. `npx prosebook lint` runs this
  anywhere. `argsOf` reports a bad option in one line, and `OPTION_COMMANDS` rejects an option the command doesn't read.
- `src/next.ts`: `withProsebook`, the Next config wrapped. Generates and watches in the dev phase only, renders in the build
  phase, and hands Turbopack rules for the generated modules, matched by file name then by the path's end (Turbopack's root
  may be the monorepo's). `loader.ts` is the loader those rules name by path (a tsdown entry of its own, shared with
  `webpack.ts`). In a build the loader gets each locale's pruned module as options, so no config is loaded in Turbopack's
  workers; in dev, in the browser, the index sets the hot set and starts the record of reads (imported by a relative path),
  and each locale, run again by Fast Refresh, updates the copies. Where deictic is installed, the dev config is wrapped in
  its `withDeictic` too, with the copy inspector, which an app's own `withDeictic` around it merges. With `split`, Turbopack
  having no virtual modules, the areas are files under `node_modules/.prosebook/areas` (`areaFile`), foreign code to
  Turbopack, written by `writeAreas` (`chunks.ts`, which webpack's plugin shares) in a build, pruned. Dev's rules don't
  split; the index's browser rule hands over the split index, and a rule per source extension under `scan.dirs`, in the
  browser, not foreign, and matched by content (a quote, then an area), runs the loader to append the part imports, each
  key's part read from `parts.json` beside the area files, which a build writes. An app's own rule for a glob ours shares
  stays, first, in a list. Turbopack only: Next 16 fails a Turbopack build whose config has a `webpack` key. Its export has a
  `default` condition, since Next `require`s the config.
- `src/webpack.ts`: `ProsebookPlugin`, for webpack and Rspack. Its rule is added as the plugin is applied, before the
  config loads, so it names the plugin, and `loader.ts` finds each module's options in `pluginModules`, which the plugin
  fills before each compile: Rspack fixes a rule's options when it reads the config. Production mode prunes as Next does
  (`scanSources`, the index from `buildIndex`); otherwise each locale self-accepts through `import.meta.webpackHot` and hands
  its messages to the copies (`notifyingLocale`), and the index accepts its update unless the locales changed. Watching, it
  regenerates through `watchCatalog`. With `split`, in a production build for the browser, it does as Next does, with the area files
  `writeAreas` (`chunks.ts`) writes under `node_modules/.prosebook/areas`, with a `package.json` saying they have side effects
  (an app's `"sideEffects": false` would drop their imports), and a second rule over the app's source under `scan.dirs`
  (`sourceTest`), whose options the registry holds under `SOURCES`, appending the area imports. In development mode, where
  deictic is installed, `apply` applies deictic's `DeicticPlugin` with the copy inspector, both `require`d (`apply` is
  synchronous, and deictic's plugin sets the dev server's middleware there), and the index starts the record of reads.
  `test/webpack.test.ts` runs both bundlers.
- `src/metro.ts`: `withProsebook` for Metro (React Native, Expo). Metro has no loaders and decides dev or production per
  bundle, so its resolver (`context.dev`) sends each generated module to a file under `node_modules/.prosebook/metro`, all
  written as the config loads, before Metro reads the files. In dev each file is a wrapper re-exporting the generated module that
  calls `module.hot.accept()`, where Metro's runtime stops an update, and hands its messages to the copies; in production
  the module pruned (`scanSources`), whose unseen reads fail only a production resolve, so the dev server starts. A
  wrapper's own imports pass through. Its watcher isn't `persistent`, as the same config serves `metro build`. Its export
  has a `default` condition, since `metro.config.js` `require`s it. No example: `test/metro.test.ts` bundles with Metro
  both ways, and nothing here runs a device.
- `src/bun.ts`: the Bun plugin. `Bun.build` names `entrypoints`, so the plugin prunes there; the dev
  server (bunfig.toml's `[serve.static]`) names none, so there the plugin watches and appends the Vite
  plugin's hot code, which Bun's `import.meta.hot` runs as Vite's does, and starts the record of reads from
  the index unless `NODE_ENV` is `production`. Where deictic is installed it sets up deictic's Bun plugin with the copy
  inspector last, as Bun loads with the first `onLoad` that answers. `inspector()` is deictic's endpoints with the
  plugin, as `Bun.serve` routes (awaited); the Bun example imports it only in dev, and the example's build marks the
  module external.
  With `split`, out of the dev server, areas are modules of its own namespace, and the source under `scan.dirs` is loaded
  here to append their imports, as Bun has no transform hook. A full-stack `Bun.build` loads each
  module once per side and names it in `onLoad`'s `side`, not in Bun's types (a server's own build
  names `server` too); only `client` splits. A split build turns on Bun's metafile, which names the
  file each lazy locale's part of a group went to; `onEnd`, once the files are written, writes them
  to `node_modules/.prosebook/area-files.json` and fills the server index's placeholder `areaFiles`
  in the written output, from this build's page or, in a server's own build, from that file.
  bunfig.toml takes a module's default export, so the example's dev plugin is `prosebook.plugin.ts`.
- `src/astro.ts`: the Astro integration: the Vite plugin, and the dev module injected into every
  page, since a page Astro renders may have no script importing the index; where deictic is installed, deictic's Vite
  plugin with the copy inspector and its client injected too (the Vite plugin's own is off there). Astro leaves a module the
  browser imports too to the browser's hot update, which can't change the HTML the server wrote, so
  `reloadOnEdit` drops a generated module's update from the server's runner and reloads the page.
- `src/deictic/`: the copy inspector, a deictic plugin (`prosebook/deictic`, `prosebook/deictic/client`). deictic is an
  optional peer, imported only where it's installed: `register.ts` is how the integrations add it (`copyInspector`, the
  plugin or nothing; `added`, deictic's options with `defaults: true`, so an app's own deictic and its own `prosebook()`
  win; `NO_DEICTIC`, said once where `inspect` is unset and deictic missing). `index.ts` is the server half: `apply` turns
  an `EntryEdit` into each changed catalog file whole (`editsOf`), as `TextEdit`s deictic writes and keeps in its history,
  a file the edit makes from offset 0; `routes.ts` (nothing of deictic's, so the playground carries none) answers
  `entry` (GET a view, POST a check as it's typed), `place` (where an entry is, from deictic's root, for `context.edit`)
  and `reads`, what `serverReads` records in the dev server's own process, where Vite's and Astro's renders run, until the
  last dev server using it closes (deictic's `onClose`, counted in `__PROSEBOOK_SERVED__`).
  `client.ts` is the page half: `pointing` outlines the string under the pointer and `tag` puts its key in deictic's caption,
  purple (`PURPLE`, as the panel's key, which outlines the string while hovered), `pressed` takes the string
  under the press before the popup covers it, and `mount` edits that one (`panel.ts`), the spot's (`context.at`), or
  lists the strings in the element to pick. `locate.ts` matches text under the pointer to the reads the runtime
  reported, since the DOM carries no keys, and to those the server reported; its test drives `keyAt` over a DOM.
  `reads.ts` is the record (`listen`, once per page, which each integration's dev module calls before any copy reads).
  `panel.ts` draws in deictic's shadow root with its custom properties, every class under `.prosebook`: the text as read
  and, beside a translation, the source; the rest under More, closed each time; Save shows its keys as caps. While typing it posts
  the edit unsaved and shows the view's `findings`, each with its `fixed` text, so no lint code ships to the browser;
  Save is `context.apply`, and `unsaved` names Save while there's an edit. Its comment field and the Mark for removal toggle beside Save write
  the entry's `comment` and `remove`: requests for whoever edits next, which `loadCatalog` reports as warnings so agents
  find them. Keep it lean: what the tab doesn't show by default belongs under More, and editing as YAML is the editor's.
- `src/tools/entry.ts`: an entry in every locale, as fields, and edits to it. Every edit is checked as the whole catalog (`loadCatalog`'s `unsaved`, which also reads
  translation files an edit would create) before a file is written; fields go into the parsed document
  so the rest of the file stays as it was. An empty translation removes the key from its locale.
  `applyFixes` makes the edits lint findings carry, the same way, and `importTranslations` a locale's
  translations from `todo`'s YAML filled in, leaving out each entry its own file reports. A finding's `match` is found in the
  message's text through its literals (`literalsIn`), since the readings lose positions; a literal
  escaped in the text has none, so neither has a finding in it.
- `src/playground.ts`: `prosebook/playground`, `play` and `fix`: `render`, `lint` and `applyFixes` over files held in
  memory, each locale compiled and run for `createCopy` (`evaluatedCatalog`, `evaluated.ts`, which `prosebook/test` shares). A second tsdown build, for the browser, replaces each `node:`
  module the tools import with its stand-in in `src/browser/` (`BROWSER_SHIMS`): `fs.ts` is the in-memory volume every
  call fills anew, `path.ts` POSIX paths. A tool that reaches a new Node API needs it there too, or that build fails; keep
  `oxc-parser` and TypeScript out of what `playground.ts` imports. `test/playground.test.ts` builds it the same way, as
  from source the tools would read the real disk. The homepage's demo (`site/src/demo/view.ts`) loads it lazily.
  `standalone` is deictic's endpoints for the prosebook plugin alone over files it keeps, a deictic `Standalone`: each
  request loads them into the volume and is answered in the same turn (`withConfig`, `routes.ts`, a POST's body read
  first), since any other call clears the volume; `apply`, `undo` and `redo` keep a history of their own in memory.
- `src/test.ts`: `prosebook/test`, the catalog in a test: `copy`, loaded with top-level await from the nearest config up
  from the working directory (a failed load kept, thrown by each read, so importing `loadCopy` alone works), and
  `loadCopy`. It renders the YAML in memory (`render` without native targets, `evaluatedCatalog`), and makes a copy per
  locale up front, each awaited, since `setLocale` is asynchronous and `in` isn't; `negotiate` falling back to the source
  is refused there. Its copies throw from `onMissing` and `onError`, as a test should fail, and lend it their `number`, `date`, `list`,
  `duration` and `relative`. `match` (`partial`: anywhere, `'start'` or `'end'`) is
  `matcher.ts`'s `messageRegExp` over the locale's AST, found along `chainOf`: each element a pattern, a placeholder not
  given `ANY`, a plural or select not given every arm, one given rendered alone by `renderer` (`compile.ts`), so its text is
  the runtime's; the arm a given plural or select takes is learnt by rendering it with each arm saying its own name
  (`rearmed`), and a `#` by every arm saying `#`. A `distance` is a Levenshtein budget over the message's own words,
  written out as alternatives, since Playwright hands the browser a regular expression's source: `patternOf` splits it
  between the first element with words and the rest, a literal word by word (each edit is one word's or one space's,
  so the split loses no alignment, and is far shorter than splitting by character), and `fuzzyPattern` spends it in a
  word. It grows as the length to the power of the distance, so past `LONGEST` it throws. `tests.ts`: `test-text`, the literals in test files (`scan.tests`
  and the `*.test.*`/`*.spec.*` files under `scan.dirs`, `testFiles`) that say a message in any locale, of those a test expects
  (`expectedLiterals`: a matcher's or a locator's arguments, `isMatcher`, `LOCATORS`, `HAS_TEXT`, less any the file also
  puts in elsewhere) (`says`: the whole text, a number not given matching only text with no letters (`numbers` in
  `messageRegExp`, `\P{L}`), a placeholder taking words only beside `PHRASE_WORDS` of the message's own, at least half its
  letters the message's own, each arm of a plural or select a pattern of its own, `textsOf`, up to
  `MOST_TEXTS`, so an arm that is only a placeholder matches nothing; never one word, often test data equal to a label;
  a literal `looksLikeCode` only a plain message saying it alone), past titles, imports, keys and every
  argument of a read (`READS`: `copy.t('k', { source: 'GitHub' })`, `copy.in('de')`) (`testLiterals`); `fixTestText`
  writes `copy.t` (no placeholders) or `copy.match`, and the import after the file's last, which `scan --fix` runs and
  `check` warns of. A file binding a `copy` of its own (`copyBinding`) gets only `copy.t`.
- `src/tools/review.ts`: `prosebook diff`, the copy changed since a git revision. The base's catalog,
  translations and lock are read out of git (`ls-tree`, `show`) into a temporary folder and loaded with
  this project's config; entries are compared by key, a key gone and one come with the same words
  being a rename. Stale locales come from `reconcile` over the working lock, findings from `lint`,
  kept to the locales whose words the change wrote, and the tests still saying an entry's old text (`oldInTests`, through `tests.ts`). Text in `git diff --word-diff`'s notation, or
  Markdown for a pull request's comment, opening with `REVIEW_MARKER` and every cell escaped.
- `src/tools/judge.ts`: `prosebook judge`, each entry held to the guidelines by the config's
  `judge.models`, each a `Judge` (an `id` and `judge({ state, questions })`). `askedOf` builds one request
  per entry and locale some guideline reads (`applies`, as the lint decides), the entry as JSON state
  with `judge.prompt` as `notes` and every guideline it's held to, so each is weighed with the rest,
  and two boolean questions per guideline, whether it concerns the entry's role and whether the entry
  breaks it, multiplied: asked as one, a fast model found a guideline for controls broken by hints.
  Each answer is kept in the lock's `judged` (per locale, key, rule and judge, `<hash>:<probability>`,
  `serializeLock` writing each entry's on one line, and the CLI `brokenGuidelines` on one per entry),
  the hash over `PROMPT`, the model's `id`, the state and the questions, so a run (`judgeCatalog`) asks
  each model only what it hasn't answered; raise `PROMPT` when the questions' words change. A run hands its `save` the
  verdicts so far every `saveEvery`, whole each time, which the CLI writes to the lock (`writeVerdicts`, beside the lock
  then moved over it, so a kill mid-write leaves no half lock), goes on past a request that fails and gives up on a
  model at `STOP_AFTER` of its own in a row (`stopped`), and ends early on its `signal`, which the CLI's `interruptible` aborts on the first Ctrl+C. With several
  models, the first in `models` that answered an entry decides it, by the guideline's own threshold
  (`judge.thresholds`, over `DEFAULT_THRESHOLDS` in `config.ts`), else the model's own `threshold`, else
  `judge.threshold` (0.5: the product of two answers of about 0.7). `check` fails on entries `unanswered` as
  written (`checkUnjudged`, `cli.ts`) unless `judge.unjudged` is `warn`. The author is the judge `AUTHOR`: `approve` writes `<hash>:0`
  (`authorHash`) under a hash of the entry's own state and the one rule's description, text in code by
  its words alone, so a new model or prompt keeps it, against any rule: those the lint finds broken
  (`heldTo`), and with a judge every guideline held to. An approved guideline is neither asked nor found
  broken, and `judgeCatalog` keeps approvals of other rules while they hold. `reconcile` and
  `rename` keep `judged` as it was. `lint` takes a `Verdict` (`verdictsOf`, with or without a judge),
  asks it of each rule compiled from a `guideline` (`isGuideline`, a `WeakSet` filled by `compileRule`),
  and of any other rule that fires, which an approval (`false`) passes; a guideline with
  no verdict is unjudged, so its `allow` isn't called stale. A judge may give a `suggestion`, the
  entry rewritten, kept in the lock's `suggested` (`docsSuggested` under `--docs`) under a hash of the
  entry's state as asked, and only where `suggestionHolds`: it parses with the source's placeholders and
  tags (`driftFrom`, `catalog.ts`). `verdictsOf`'s `suggestion` reads it back; `lint` sets it on the
  finding of a broken guideline as a whole-text `fix` marked `unsafe`, which only `lint --fix --unsafe`
  writes. Text in code and the docs keeps each placeholder's source in `argDocs` (`Scanned.holes`),
  which the judge reads as what the placeholder holds and `asWrittenIn` writes the rewrite back with.
  `src/ai.ts` is `prosebook/ai`, a tsdown entry of its own so only it imports `ai`, an optional peer:
  `decisionJudge`, a `Judge` over an AI SDK decision model through `experimental_decide`, and
  `languageJudge`, over a language model through `generateText`'s structured output, each question a
  probability, and the rewrite where it finds one broken, each named by its `id` option, else by provider and
  model (`idOf`), so a model reached through another provider keeps its answers only under an `id`; and `languageTranslator`, a `Translator` over
  a language model, the prompt in and the reply's text out. Its cost is the AI Gateway's where it says
  one, else the tokens at the `price` given.
  `src/prose.ts` is `prosebook/prose`: `proseJudge` and `proseTranslator` over Prose's chat completions API
  with `fetch` alone, no `ai`, the judge's questions as a strict JSON Schema, its `references` (voice samples)
  on every request, `ask` false without `SLASHY_API_KEY`. Past 30 seconds Prose answers 200 and sends its error
  late in the body, so `complete` reads the body before the status; it asks again on 429, 502 and 503 and
  their codes (`RETRY_CODE`), and says the fix for the rest (`FIXES`). `src/models.ts` is what these entries
  share and nothing of the tools': the judge's instructions, prompt and schema (`judgeInstructions`, `judgePrompt`, `judgeSchema`),
  which say each guideline once, from the request's `guidelines`, as a language model reads the whole request at once, where a
  decision model answers each of `questions` alone. What the questions mean is in both `questionsOf` (`judge.ts`) and
  `INSTRUCTIONS`, so keep the two in step,
  reading its answer (`readJudgeOutput`), `priced`, and the wait before a retry.
- `src/subscription.ts` is `prosebook/subscription`: `claudeJudge`, `codexJudge` and their translators, each request a run of the
  vendor's own CLI (`claude --print`, `codex exec`) on the user's plan. The AI SDK's `HarnessAgent` adapters don't fit, as each needs a
  network sandbox and neither documents a way to replace the system prompt. What each run strips was found by pointing the CLIs at a local
  server and reading the request, so do that again before changing the arguments, and once signed in, as Claude Code adds the
  account's email only then. Codex refuses a config key it doesn't know, and
  Claude Code's `--bare` never reads the sign-in. Variables are taken out by pattern (`NOT_CLAUDE_PLAN`, `NOT_CODEX_PLAN`), since an
  agent running prosebook hands down its own session's. On Windows `programOf` runs what an npm `.cmd` shim names, never a shell.
  `test/subscription.test.ts` puts stand-in CLIs on the PATH.
- `src/cloud.ts` is `prosebook/cloud`: `cloudJudge` and `cloudTranslator` over the API of the private `prosebook-cloud` repo,
  which holds the models, the prices and the allowance. `cloudJudge` never sets `ask: false`, as `check` would then pass
  entries nobody judged when nobody is signed in. `src/session.ts` is what it shares with the CLI's `login`, `logout` and
  `whoami`: the address (`PROSEBOOK_CLOUD_URL`, for a cloud on localhost), the device-code sign-in, the credentials file,
  which keeps a token per address so a token never goes to another cloud, and `ask`, a `/v1` request as whoever is signed in.
  The file is under `~/.config` on Windows too, since a packaged app's `%APPDATA%` is its own. A test of the CLI against a
  server in its own process awaits `Bun.spawn`, as `cli` (`fixture.ts`) blocks.
- `src/tools/setup.ts`: what `prosebook init` does past the config and catalog (`cli.ts`'s `init`), which is deictic installed with
  the project's package manager where the project can't import it (`--no-install` says the command), and the integration
  added to the bundler's config (`bundlerOf`, from the dependencies) through deictic's own editor, `deictic/setup`'s
  `addToConfig`, imported from the project by path (`packageDir`, `exported`): Node keeps the failed lookup from before the
  install for the process, so `require.resolve` misses it. An install counts by what landed, not its exit code (pnpm 11
  fails over ignored build scripts). Last in the list, as deictic goes first; Next's and Metro's configs wrapped. The
  config `init` writes for a Next app sets `importExtension: ''`, which Next's integration requires (`bundlerOf` again).
  `scripts/setup-matrix.mts` runs all of it for real, the packed tarball in fresh starters, with each package manager.
  Bun, a config it can't read, or a deictic without that editor get the snippet. `test/setup.test.ts` runs it in folders
  outside the repo, so nothing above them is found.
- `src/tools/find.ts`: `prosebook find`, entries by the words in any arm (lint's `readings`) and by the key past the area.
  The writing guide tells writers to run the command before adding an entry.
- `src/tools/rename.ts`: `prosebook rename`, a key and the keys under it moved as text, each entry's
  YAML block (`snippetOf` and the comments above it) cut from its file and written, rekeyed, to its new
  area's, in every locale; the lock's anchors moved with it, the messages saying it as an entry
  (`rewriteReferences`), and string literals naming a key, or a
  prefix under the one renamed, rewritten in the code (`scan.ts`'s literal reading, not calls), which is every
  source file under the config's folder and `scan.dirs`, so a test in `e2e/` follows. A prefix that only may
  reach a renamed key is named, unless something other than a reader is called with it (`CALLED`, `ALIAS`). Checked
  through `checkEdit` before anything is written; `loadCatalog` reads a catalog file the rename would
  create, as it does a translation file. `planMerge` is `lint --fix --unsafe`'s merge of each
  `duplicate` group with an entry in the paths the run names (its `inScope`), the whole group, through the same moves
  and code rewrite (`rewriteCode`, here without a prefix). A group
  spanning areas keeps the entry the shared area holds, else moves its first there under `sharedKey`: its
  words' slug, as `extract` names one, then with its kind, then numbered. The kept entry's context is the
  group's notes as a list, each whole (`withContext`, `entry.ts`, one note written as a string). `Message.context` is
  always a list, which every reader says note by note: the types, todo, XLIFF, the lint (a literal each) and the judge (one
  note as a string, so the lock's hashes from before lists stand). The inspector's field puts a blank line between notes. A moved entry stands a blank line apart where the
  file's entries do (`spaced`), and `cut` takes an entry's blank line with it.

`site/` is the homepage, and the only demo: an Astro site and a workspace, importing prosebook from `dist`
as the examples do, through `prosebook/astro`. `.github/workflows/pages.yml` builds it into `_site` and
deploys it on every push to main. Its words are its own catalog's (`site/copy/catalog`), read by the
page as it is built and by its scripts in the browser; code samples, names and the tool's own words, which
prosebook says in English, stay in the code. The whole page is inspectable by the real copy inspector: in dev the
integration's, and built, deictic's `standalone` (`astro.config.ts` lists deictic with the plugin, which the integration's
merges into in dev), whose client `src/inspect.ts` imports. `copy.ts` records what the build reads (the read hook, the
page's own keys only), the page carries it (`#reads`), and deictic's requests go to `src/standalone.ts`, which loads
`backend.ts` on the first: `prosebook/playground`'s `standalone` over the catalog's YAML (`import.meta.glob`, raw)
under `src/lint.ts`, the lint the config has too, answering the plugin's `reads` with `#reads`. A saved edit is played again: the hot hooks get the
messages, each text that changed is rewritten where the page says it (text nodes, `ATTRIBUTES`, the title)
and taken out of the build's reads. Open in editor opens the entry on GitHub.
Its demo (`#try`, `src/demo/`) is one catalog entry the visitor edits: `view.ts` runs `prosebook/playground`
over a catalog of that entry alone, under the strict preset, and returns the text as the app shows it, the
lint's findings as list items (in the order the text reads, each `fix` a button, made by `fixed`) and the
text with each finding's place marked, for the layer under the field, set as the field is so a mark sits
under its words. The page calls `view` as it is built, so the first view needs no script; `client.ts` calls
it on every edit, importing it once the page is idle, since it carries the tools. `samples.ts` holds the
entries it starts from, the first one slop the strict word lists find. The page stays sparse, each section one
thing: the hero (its command, `npx prosebook lint`, is that run before any setup), the demo, the agents' section (the guide, the CLI, the voice guidelines, the judge), the tones
(`src/tones.ts` reads each preset's first sentence and examples out of the guide `play` writes for it, as the
page is built, and fails the build where the guide's Tone section reads otherwise), the
catalog's (types, stale translations, the inspector), each feature a card (a drawn exhibit, a heading linking
to its section of API.md, a sentence or two), then six notes (a sketch of a line or two, a name, a sentence)
and setup with what it works with. The exhibits' words are the tools' own, copied from real output. A feature
earns a card only over one there; a smaller one a note, or the docs.
`action.yml`, at the root, is the GitHub action (`uses: gkurt/prosebook@main`), composite, so it runs the prosebook the
workflow installed (`command`): `check` as SARIF into a file, uploaded with `github/codeql-action/upload-sarif`, then
`diff --format markdown` against the pull request's base, fetched shallow, posted with `gh api` as one comment per `root`,
found again by a line the action adds after the review (`<!-- prosebook action: <root> -->`), and last the step that fails
the job where the check failed. `.github/workflows/copy.yml` runs it on this repo's pull requests, from source, over the
site's catalog and the Vite example's, the example without `check`, since it leaves translations out to show the fallback.
Both locks must hold a verdict for every entry as written, or the site's `check` fails: run `bun run judge` after
changing either catalog, and commit the locks.

`site/public/icon.svg` is the project's icon, used as the favicon, the top bar's mark and, from its Pages URL, the README's
title. `apple-touch-icon.png` (full bleed, as iOS rounds it) and `og.png`, the link preview card, are
renders of it; render them again when it changes.

The Vite example's `e2e/` is a Playwright suite over its build served by `vite preview`, through `prosebook/test`, which
CI's `e2e` job runs; bunfig's `[test] root` keeps `bun test` out of it. `examples/` holds one app per integration (`vite`, `next`, `tanstack-start`, `rspack`, `bun`, `node`) and per
binding beyond React (`preact`, `vue`, `svelte`, `solid`, each on Vite), each a
private workspace whose copy follows its `copy/catalog/WRITING.md`, and that imports prosebook from `dist` as a user's app would, so build before running
one. They share the shop catalog, but each is standalone. `scripts/smoke.mts` serves an example's
build and checks what it says; CI's `examples` job runs it after each example's check, typecheck and
build. The examples link prosebook's bin only once `dist/cli.js` exists, so CI installs again after
building. `vue` and `svelte` typecheck with `vue-tsc` and `svelte-check` on TypeScript 6, since both need
the TypeScript API that 7 lacks. `test/fixture.ts` builds projects on disk under `test/.tmp/` and evaluates
compiled messages. `test/properties/` holds fast-check properties (the writers against the readers, compiled
against `renderer`, `lint --fix`, `lint --docs --fix`, `extract` and `rename`), each with the cases it shrank to;
`PROPERTY_RUNS` (100) and `PROPERTY_SEED` (1, or `random`) run them longer. `test/preload.ts` (bunfig's) gives the framework tests Solid's and Svelte's browser
builds, which Bun would otherwise resolve to their server builds, and compiles `.svelte` files.

## Conventions

- Problem messages state the fix: `args.n is missing: say what the placeholder holds`.
- Comments say what the code can't: the reason, the constraint, the trap. Match the density around them.
- The runtime has no dependencies. Anything that needs a parser belongs in the tools.
- Imports from parent directories go through the `#src/` alias, with the extension (`#src/runtime/types.ts`).
- Prefer colocation, and early returns and guard clauses over nested conditionals.
- Check for existing helpers before creating new ones. Avoid duplication.
- Remove dead and commented-out code; don't preserve old APIs unless asked.
- When moving code, don't leave a re-export behind. Update every importer and delete the old definition.
- Line endings are LF, on every OS. Scripts that write files must write LF too. On Windows, Python's text
  mode writes CRLF unless opened with `newline=''`.

## Documentation

When changing user-facing APIs, update API.md and AGENTS.md in the same change. Documentation mustn't
go stale. API.md is the full reference, each feature an example and short notes. README.md is the
overview, kept short. A new feature gets a line there at most, linking to its section of API.md. How
something works inside belongs here, not in either. CONTRIBUTING.md is the same workflow for people.
