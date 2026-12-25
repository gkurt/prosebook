import type { ProsebookConfig } from 'prosebook/config';
import { claudeJudge } from 'prosebook/subscription';
import { lint } from './src/lint.ts';

export default {
  catalog: 'copy/catalog',
  out: 'src/copy',
  source: 'en',
  lint,
  // Asked by `prosebook judge` (`bun run judge` at the repo's root); lint reads the verdicts the lock holds.
  judge: {
    // Claude, on the plan of whoever is signed in to Claude Code.
    models: [claudeJudge()],
    prompt: "prosebook's homepage: what it is and how it reads, for developers deciding whether to use it.",
  },
} satisfies ProsebookConfig;
