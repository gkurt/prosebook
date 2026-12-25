import type { ProsebookConfig } from 'prosebook/config';
import { claudeJudge } from 'prosebook/subscription';

/**
 * The repo's own words: no app copy, so no catalog, and the docs read with `prosebook lint --docs`
 * (`bun run docs`) and judged with `prosebook judge --docs` (`bun run docs:judge`). The site has
 * its own config and catalog, under `site/`.
 */
export default {
  catalog: false,
  docs: ['README.md', 'API.md', 'CONTRIBUTING.md', 'AGENTS.md'],
  lock: 'prosebook.lock.json',
  lint: {
    extends: 'strict',
    // Names, one word each: `Native` for React Native.
    properNouns: ['Rspack', 'Native', 'Expo', 'JavaScript', 'MessageFormat', 'Rust', 'Swift', 'Kotlin'],
  },
  judge: {
    // Claude, on the plan of whoever is signed in to Claude Code.
    models: [claudeJudge()],
    prompt: "The docs of prosebook, a library for an app's copy: read by developers setting it up and by agents changing it.",
  },
} satisfies ProsebookConfig;
