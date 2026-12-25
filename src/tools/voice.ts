/**
 * The `voice` plugin: the habits of copy written off the code, as a model or a developer tends to write
 * the copy, said in the writing guide so the writer meets them first. Written for English, so on only
 * where the source is; `'voice/*': 'off'` turns them all off.
 *
 * Most are guidelines, matters of meaning a word list would flag in sound copy as often as it caught,
 * which a judge weighs (`judge.ts`). The rest are checks, each a pattern found reliably enough to flag
 * every time: words that point at a thing in place of naming the thing, semicolons, a colon before a
 * clause, verbs that give a thing a voice or legs, a modifier opening a sentence, a participle tagged
 * onto a noun after a comma, and a remark that the work isn't tested or built. The pointing words, the
 * semicolons, the verbs and the remarks are checked in each entry's `context` too, as a writer copies the
 * context's words into the copy.
 */
import { phrase, type CheckRule, type Plugin, type Report, type RuleContext } from './lint.ts';
import { asWritten, HOLE } from './places.ts';

/** `of its own`, `of their own` and `of {name}'s own`: a thing named before, pointed at. */
const OF_OWN = new RegExp(String.raw`(?<![\p{L}\p{N}'’-])of\s+(?:its|their|[\p{L}\p{N}${HOLE}]+['’]s)\s+own(?![\p{L}\p{N}'’-])`, 'giu');

/** `there is` and `is there` say that something exists, and point at no place. */
const EXISTENTIAL = /^(?:is|are|was|were|isn't|aren't|wasn't|weren't|'s|will be|has been|have been)(?![\p{L}'’-])/iu;
const ASKED = /(?<![\p{L}'’-])(?:is|are|was|were)\s+$/iu;

/** `it` and `they` are left to the judge, as only meaning tells `Copy the link and share it` from `Choose where it is stored`. */
const POINTING = ['its', 'their'];

/** Whether `there` at `index` of `text` says that something exists, rather than naming a place. */
function existential(text: string, index: number): boolean {
  return EXISTENTIAL.test(text.slice(index + 'there'.length).trimStart()) || ASKED.test(text.slice(0, index));
}

const THERE = /(?<![\p{L}\p{N}'’-])there(?![\p{L}\p{N}'’-])/giu;

/** Words in double quotes, which a message mentions rather than uses: `"its name"` in a finding naming the habit. */
const QUOTED = /"[^"]*"|“[^”]*”/gu;

/**
 * Every reading of the message, with `of its own` left out, as `of-its-own` finds that and says the fix, and what
 * double quotes hold.
 */
const unowned = ({ text }: RuleContext) => text.variants.map((v) => v.replace(QUOTED, ' ').replace(OF_OWN, ' '));

const pointing: CheckRule = {
  description: 'Copy should name the thing instead of using `its` or `their`, and name the place instead of using `there`.',
  recommended: 'warn',
  // One right after the name reads well, as in `Delete the account and its data`, and no pattern tells that one apart.
  strict: 'warn',
  context: true,
  check: (context) => {
    const variants = unowned(context);
    const said: Report[] = POINTING.filter((word) => variants.some((v) => phrase(word).test(v))).map((word) => ({
      message: `"${word}" points at a thing in place of naming the thing: write the name, as "the workflow's name" in place of "its name", or leave the word out`,
      match: word,
    }));
    const there = variants.some((v) => [...v.matchAll(THERE)].some((m) => !existential(v, m.index)));
    if (there) said.push({ message: '"there" points at a place: name the place, as "in the sandbox"', match: 'there' });
    return said;
  },
};

const ofItsOwn: CheckRule = {
  description:
    'Copy should not use `of its own`. Write `Each session gets a separate folder` instead of `Each session gets a folder of its own`.',
  recommended: 'warn',
  context: true,
  check: (context) => {
    const found = context.text.variants.flatMap((v) => [...v.matchAll(OF_OWN)].map((m) => m[0]))[0];
    if (found === undefined) return [];
    const message = `"${asWritten(found, context)}" points at a thing named before: write "separate", "dedicated" or "per session", as "Each session gets a separate folder"`;
    return [{ message, match: found }];
  },
};

const semicolons: CheckRule = {
  description: 'Two facts should be two sentences instead of one sentence with a semicolon.',
  recommended: 'warn',
  context: true,
  check: ({ text }) =>
    text.variants.some((v) => /(?<!&#?\w+);(?=\s|$)/.test(v))
      ? [
          {
            message: 'a semicolon joins two facts: end the first with a period, and start the second as a new sentence',
            match: /(?<!&#?\w+);(?=\s|$)/,
          },
        ]
      : [],
};

/** A colon, then a lowercase word: the start of a clause, or of a list. */
const COLON = new RegExp(String.raw`(?<=[\p{L}\p{N})"'”’])\s*:\s+(?=\p{Ll})`, 'gu');

/**
 * A list's items, between commas, `and` and `or`, what brackets hold left out: two or more of three words at most, or
 * five or more of six at most, as `tags, compact notation, a long unit, a time zone name, an MF2 option from an argument`.
 */
function isList(after: string): boolean {
  const items = after
    .replace(/\([^()]*\)/gu, '')
    .split(/,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+/u)
    .filter((s) => s.trim() !== '');
  const longest = Math.max(...items.map((item) => (item.match(/\p{L}[\p{L}'’-]*/gu) ?? []).length));
  return (items.length > 1 && longest <= 3) || (items.length > 4 && longest <= 6);
}

/** Words before a colon that announce what follows as items: `two bundlers:`, `the following:`, `both:`. */
const ANNOUNCES = /\b(?:two|three|four|five|several|multiple|both|these|the following)\b(?:\s+[\p{L}-]+){0,5}\s*$/iu;

const colonClause: CheckRule = {
  description:
    'Two facts should be two sentences instead of one sentence with a colon. A colon is fine between a label and a value, as in `Region: {region}`, and between an error and the cause.',
  recommended: 'warn',
  on: { kind: ['description', 'state'], docs: true },
  check: ({ message, text }) => {
    if (message.surface === 'error') return [];
    // A doc's line opening with a label, as `Default: the same as build.target` and `Note: …` are written, is a label's value.
    const doc = message.places?.[0]?.via === 'doc';
    for (const v of text.variants) {
      for (const m of v.matchAll(COLON)) {
        // To the sentence's end: a clause is three words or more, and not a list of short items.
        const after = /^[^.!?…]*/u.exec(v.slice(m.index + m[0].length))![0];
        const words = after.match(/\p{L}[\p{L}'’-]*/gu) ?? [];
        if (words.length < 3 || isList(after)) continue;
        // From the sentence's start: a colon after `two bundlers` or `the following` opens its items.
        const before = /[^.!?…]*$/u.exec(v.slice(0, m.index))![0];
        if (ANNOUNCES.test(before)) continue;
        if (doc && (before.match(/\p{L}[\p{L}'’-]*/gu) ?? []).length <= 3) continue;
        return [
          {
            message:
              'a colon joins two facts here: end the first with a period, and start the second as a new sentence, as "None. Every event starts work."',
            // The colon that joins, with the words either side, as a text may hold a colon before it that opens a list.
            match: `${/\S*$/u.exec(v.slice(0, m.index))![0]}${m[0]}${words[0]}`,
          },
        ];
      }
    }
    return [];
  },
};

/** Verbs that give a thing a voice or legs, and the verbs a product uses in their place. */
const FIGURES: [words: string[], fix: string][] = [
  [
    ['come', 'comes', 'came'],
    'makes a thing move: write the verb the product uses, as "runs" for a schedule or "is received" for an event',
  ],
  [['say', 'says', 'said'], 'gives a thing a voice: write what happens, as "sets", "shows" or "lists"'],
  [['ask for', 'asks for', 'asked for'], 'gives a thing a voice: write "requests" or "requires"'],
];

const figurativeVerbs: CheckRule = {
  description:
    'Copy should not say that a thing comes, says something or asks for something. Write `Runs every Monday` instead of `Comes every Monday`.',
  recommended: 'warn',
  context: true,
  check: ({ text }) =>
    FIGURES.flatMap(([words, fix]) => {
      const word = words.find((w) => text.variants.some((v) => phrase(w).test(v)));
      return word === undefined ? [] : [{ message: `"${word}" ${fix}`, match: word }];
    }),
};

/**
 * What may follow a participle that modifies: a preposition, a particle or a complement, `Opened from the Finder`,
 * `Left empty`, `Turned off`, or an adverb in `-ly`. A noun, an article or a placeholder makes the participle an
 * adjective, `Named values`, or a verb with the verb's object, `Added {name}`, and neither is a modifier.
 */
const MODIFIES = String.raw`(?:from|to|in|into|on|onto|off|by|for|with|without|at|as|through|over|under|after|before|during|via|per|across|inside|outside|alone|empty|blank|unset|once|again|here|up|down|out|back|away|together|\p{L}+ly)(?![\p{L}'’-])`;

const FRONT_WORD = String.raw`[\p{L}\p{N}${HOLE}'’-]+`;

/**
 * A modifier that opens a sentence before a comma: `Enabled,`, `Left empty,`, `Opened from the Finder,`,
 * `Set to Always,`, `Based on your plan,`, `Off,`. Whether the modifier describes the subject after the comma
 * or a thing the sentence leaves out, the sentence reads compressed: the subject, or a whole clause, goes
 * first. `When enabled,` opens with a conjunction, and `On a server,` with a preposition, so neither is found.
 * `-eed` is `need`, `speed`.
 */
const FRONTED = new RegExp(
  String.raw`(?:^|(?<=[.!?…]\s+))((?:\p{L}{2,}(?<!e)ed|left|shown|hidden|written|given|held|kept|chosen|taken|built|run|made|done|seen|known|found|sent|bound|unset|set(?=\s+to\s))(?:\s+${MODIFIES}(?:\s+${FRONT_WORD}){0,4})?|based\s+on(?:\s+${FRONT_WORD}){1,4}|on|off|empty|blank),\s*`,
  'giu',
);

/** Words that start a second clause about the same subject, `Saved, but not published`, not the subject. */
const JOINED = /^(?:but|not|so|and|then|yet|now|ready|since|as|until)(?![\p{L}'’-])/iu;

/** A second participle after the comma: `Accented, padded text` is two adjectives on one noun. */
const STACKED = /^\p{L}{2,}(?<!e)ed(?![\p{L}'’-])/iu;

/** A series: `Generated, formatting, imports and whitespace hunks` opens with the series' first item. */
const SERIES = /^[\p{L}\p{N}'’-]+(?:\s+[\p{L}\p{N}'’-]+)?\s*,/u;

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

const frontedModifier: CheckRule = {
  description:
    'A sentence should open with the subject or a whole clause instead of a modifier and a comma. Write `When worktrees are enabled, a session works in a worktree` instead of `Enabled, a session works in a worktree`.',
  recommended: 'warn',
  check: (context) => {
    for (const v of context.text.variants) {
      for (const m of v.matchAll(FRONTED)) {
        // A clause of three words or more follows, to the sentence's end, past an `or` that runs the modifier on.
        let rest = /^[^.!?…]*/u.exec(v.slice(m.index + m[0].length))![0];
        if (/^or\s/iu.test(rest)) rest = rest.includes(',') ? rest.slice(rest.indexOf(',') + 1).trimStart() : '';
        const words = (rest.match(WORD) ?? []).length;
        if (words < 3 || JOINED.test(rest) || STACKED.test(rest) || SERIES.test(rest) || isList(rest)) continue;
        const opening = m[1]!;
        return [
          {
            message: `"${asWritten(opening, context)}," opens the sentence with a modifier: start with the subject or a whole clause, as "When worktrees are enabled, a session…" or "A session works in a worktree when…"`,
            match: opening,
          },
        ];
      }
    }
    return [];
  },
};

/** A participle, past `need` and `speed`, or one of the irregular ones copy uses. */
const PARTICIPLE = String.raw`(?:\p{L}{2,}(?<!e)ed|written|shown|hidden|given|held|kept|chosen|taken|built|made|done|seen|known|found|sent|bound|left|run|set|spent|read|won|told|paid|sold)`;

/**
 * The end of a sentence that is a noun phrase, a comma and a participle, with an adverb at most after: `Slop, named`,
 * `Every word in your app, written well.`, `the runtime, gzipped`. The comma stands where a verb or a preposition
 * belongs. Read from the comma, so a long sentence costs one pass.
 */
const TAGGED = new RegExp(String.raw`,\s+(${PARTICIPLE}(?:\s+(?:well|right|first|again|once|together|\p{L}+ly))?)[.!…]?$`, 'iu');

/** What stands before the comma: some words, and no other comma. */
const NOUN = new RegExp(String.raw`^[^,]*[\p{L}\p{N}${HOLE}][^,]*$`, 'u');

/** `Saved, synced`: two states, as a status line lists them. */
const STATE = new RegExp(String.raw`^${PARTICIPLE}$`, 'iu');

/** Surfaces where a state beside a thing's name reads right: `Wi-Fi, connected`, a field's `Email, required`. */
const BESIDE = ['status', 'aria', 'label', 'choice'];

const tagline: CheckRule = {
  description:
    'A heading, a title or a caption should be a whole phrase instead of a noun, a comma and a participle. Write `Guidelines against slop` instead of `Slop, named`, and `The runtime after gzip` instead of `The runtime, gzipped`.',
  recommended: 'warn',
  check: ({ message, text }) => {
    if (BESIDE.includes(message.surface ?? '')) return [];
    for (const v of text.variants) {
      for (const sentence of v.split(/(?<=[.!?…])\s+/u)) {
        const m = TAGGED.exec(sentence.trim());
        const before = m === null ? '' : sentence.trim().slice(0, m.index).trim();
        if (m === null || !NOUN.test(before) || STATE.test(before)) continue;
        return [
          {
            message: `", ${m[1]}" tags a participle onto a noun: write the phrase whole, with a verb or a preposition, as "Guidelines against slop" in place of "Slop, named"`,
            match: `, ${m[1]}`,
          },
        ];
      }
    }
    return [];
  },
};

/**
 * A remark on the work, not the product: `has not been tested`, `not tested on Windows yet`, `not yet implemented`,
 * `yet to be tested`, `untested`, `TODO: …`. `Not tested` alone is a result, so `not` takes a `yet` or a `been`.
 * `verified` and `supported` are left to the judge, as `Email not verified yet` is the reader's own state.
 */
const WORK = String.raw`(?:tested|implemented)`;
const NOT = String.raw`(?:not|never|\p{L}+n['’]t)`;
const UNFINISHED = new RegExp(
  String.raw`(?<![\p{L}\p{N}'’-])(?:${[
    String.raw`${NOT}\s+(?:yet\s+been|been|yet)\s+(?:\p{L}+ly\s+)?${WORK}(?:\s+yet)?`,
    String.raw`${NOT}\s+(?:\p{L}+ly\s+)?${WORK}(?:\s+${FRONT_WORD}){0,4}?\s+yet`,
    String.raw`yet\s+to\s+be\s+(?:\p{L}+ly\s+)?${WORK}`,
    'untested',
    'unimplemented',
  ].join('|')})(?![\p{L}\p{N}'’-])`,
  'iu',
);

/** A developer's note, in capitals and with a colon, as a to-do app says `Todo` and `To do`. */
const NOTE = /(?<![\p{L}\p{N}])(?:TODO|FIXME)(?=:\s+\S)/u;

const unfinishedWork: CheckRule = {
  description:
    'Copy should not mention the work behind the product, as `not tested yet`, `not yet implemented`, `untested` and `TODO:` do.',
  recommended: 'warn',
  context: true,
  check: (context) => {
    // A status is the state of the reader's own thing: `Not tested yet` beside a connection.
    if (context.message.surface === 'status') return [];
    const variants = context.text.variants.map((v) => v.replace(QUOTED, ' '));
    const match = variants.map((v) => (UNFINISHED.exec(v) ?? NOTE.exec(v))?.[0]).find((m) => m !== undefined);
    if (match === undefined) return [];
    const message = `"${asWritten(match, context)}" remarks on the work, not the product: leave the remark out, or write the limit the reader meets, as "Windows isn't supported"`;
    return [{ message, match }];
  },
};

// Written as advice to a person, in full sentences: what to write, then an example, then what is fine. A writer copies
// the manner of a guideline as much as the advice, so a guideline has to follow the others.
export const VOICE: Plugin = {
  name: 'voice',
  rules: {
    'field-names': {
      type: 'guideline',
      description:
        'The label over a value should name the field as a noun. Write `Reporter` instead of `Reported by`, and `Members` instead of `People in this team`. This guideline isn’t about headings or group names, such as `By kind`.',
    },
    'own-words': {
      type: 'guideline',
      description:
        'Use the words that the product and the platform already use, because readers search the docs for those words. Avoid figures of speech, and avoid verbs that treat software as a person, such as want, know, say, tell or move. For example, a schedule runs instead of coming, a setting sets a value instead of saying one, a model generates text instead of writing text, and a reader enters a value instead of writing one. Write `Times less than 15 minutes apart` instead of `Times come closer together than 15 minutes`. The verbs read and write are fine when a tool really reads or writes something, as in `Couldn’t read the file`. A switch should be `Enabled` or `Disabled`, or `On` or `Off`, instead of a phrase about what the switch does, such as `Starts work`.',
    },
    'no-instructions': {
      type: 'guideline',
      description:
        'The text on a control should say what the control does, not how to use the control. Write `Replay` instead of `Click this if you want to replay`. A hint or a tooltip can explain a gesture that no label shows, such as `Drag to reorder`. A message about a result should say what the reader got, not what the code did. Write `Saved` instead of `Your changes were sent to the server`.',
    },
    'placeholder-values': {
      type: 'guideline',
      description:
        "A message should read correctly with every value that a placeholder can hold, including long values, plurals, names that end in s and words that start with a vowel. Avoid adding a possessive to a placeholder or an article before one, because the result can be `Sales's usage` or `a Enterprise plan`.",
    },
    // The habit of a writer who had the component in view: the pronoun's referent is in the code, the
    // entry's context or the prompt, and seldom on screen beside the line.
    'familiar-context': {
      type: 'guideline',
      description:
        'A reader should be able to tell what every pronoun refers to from the message alone. Use `it`, `they`, `them` or `these` only when the same message has already named the thing, and only one thing fits. A pronoun is fine in `Delete the file, or move it to another folder`, because `it` can only mean the file. `These expire after a week` breaks this guideline, because nothing in the message says what expires. Be stricter with `its` and `their`, which often stand in for a missing name or add nothing. Write `The workflow’s name, instructions and models` instead of `Its name, instructions and models`, and `Each agent has separate tools` instead of `Each agent has its own tools`. A single `its` right after the name is fine, as in `Delete the account and its data`. Name a place instead of writing `there`. A short status or label next to the thing, such as `Added` or `Disabled`, doesn’t need the name.',
    },
    phrases: {
      type: 'guideline',
      description:
        'A status, a detail, a toast or a label should be a short phrase instead of a full sentence. Write `Saved` instead of `Your changes have been saved.` To turn a sentence into a phrase, leave out the subject and the helping verb. A full sentence in one of those places, with a subject and a helping verb, breaks this guideline. A phrase follows this guideline even when the phrase is long, as in `Sandbox saved to resume later`, `Password set for {email}` and `Signing in with GitHub…`.',
    },
    // The habit of a model writing as an ad would. No word list finds the next one, so the judge weighs the manner.
    // An error, as a line written for effect is wrong on every surface.
    performing: {
      type: 'guideline',
      recommended: 'error',
      description:
        'Don’t write like an ad. Write plainly, the way a competent adult explains something to a respected colleague, in words the writer would say out loud in a meeting. Don’t write slogans, punchlines, wordplay, dramatic pauses or fragments clipped for effect, and don’t try to sound bold, clever or cute. Write `Use open models instead of third-party vendors` instead of `Off frontier models, fast.` To fix a line like that, start again from the plain fact instead of polishing the line. Don’t praise the product, and don’t make a claim that the reader can’t check, such as `The fastest way to manage your team`. A heading can state a benefit that the reader can check, such as `Automatic updates for every device`. A short, plain label, status or button, such as `Saved`, `3 running` or `No API keys`, is also fine.',
    },
    // `fronted-modifier` finds the participles a pattern can; the judge weighs the rest, a state written as an
    // adjective or a phrase (`Offline,`, `Outside a repository,`), which no pattern tells from a time or a place.
    'state-consequence': {
      type: 'guideline',
      description:
        'When a message says what happens under a condition, write a full sentence, and write the condition as a clause that names the thing. Write `When worktrees are enabled, each session works in a worktree` or `Each session works in a worktree when worktrees are enabled`. Don’t open with only a state and a comma, as in `Enabled, a session works in a worktree`, `Offline, the app queues each change` or `Outside a repository, sessions share the configuration folder`. A sentence can open with a time or a place that is clear without a verb, as in `On the server, each request gets a separate copy`.',
    },
    // The habit of an agent reporting on the task inside the copy. `unfinished-work` finds the common wordings.
    'development-status': {
      type: 'guideline',
      description:
        'Describe how the product works for the reader. Don’t mention the work behind the product, such as what was tested, checked, built or left for later. Leave the remark out, or state the limit as a fact. Write `Windows isn’t supported` instead of `This has not been tested on Windows yet`, and `Exports up to 1,000 rows` instead of `For now, only small exports are handled`. The status of something that belongs to the reader, such as `Connection not tested yet` or `Email not verified`, is fine. Announcing a feature or a beta, such as `Coming soon`, is also fine.',
    },
    pointing,
    'of-its-own': ofItsOwn,
    semicolons,
    'colon-clause': colonClause,
    'figurative-verbs': figurativeVerbs,
    'fronted-modifier': frontedModifier,
    tagline,
    'unfinished-work': unfinishedWork,
  },
};
