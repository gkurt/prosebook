---
packages:
  'prosebook': minor
---

### `prosebook/subscription`: a judge and a translator on your Claude or ChatGPT plan

`claudeJudge()` and `claudeTranslator()` ask Claude through Claude Code, and `codexJudge()` and `codexTranslator()` ask an OpenAI model through Codex, as whoever is signed in to the CLI on this machine, with no API key. Each CLI runs without its own system prompt, your settings, MCP servers, skills or the project's instructions, so an answer rests on the entry and the guidelines.
