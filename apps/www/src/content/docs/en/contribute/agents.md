---
title: 'Contributor Agents'
description: 'How coding agents work in Proto UI using AGENTS.md and focused engineering skills.'
---

Proto UI keeps its agent entry point short and engineering-focused. Coding agents start from [AGENTS.md](https://github.com/Proto-UI/Proto-UI/blob/main/AGENTS.md) and load only the domain skill they need under `.agents/skills/`.

Skills are written in English so models share one concise technical guide, while communicating with contributors in whatever language the user uses.

## Core working principles

- **Definition-first:** Check applicable `spec/**` entities and their lifecycle (`active`, `draft`, `deprecated`, `removed`) before editing implementation or docs.
- **Thin compiler:** Compile shared definitions through compile-time IR without hard-coding component-name dispatch or adding a second framework runtime.
- **Clean refactoring:** Delete obsolete logic completely rather than leaving compatibility shims behind just to keep legacy assertions green.
- **Behavior-based testing:** Test observable contracts, types, and real builds rather than static file hashes.
- **Plain communication:** Keep commit messages and PR descriptions direct—state what changed, why, and which commands passed.

## PR and review workflow

- **Internal PRs (same-repository branches):** Run focused local checks, open the PR, let lightweight PR CI and native DCO (`git commit -s`) pass, and merge linearly onto `main`. Heavy suites run on scheduled Nightly cycles.
- **External / fork PRs:** Independent review (`APPROVED`), license/provenance verification, and DCO are required before merge.
- **Human decision boundaries:** Pause for genuinely unresolved product direction or privileged/irreversible operations (npm publication, releases, access, secrets, rulesets, security disclosure).

See the [skill catalog](/en/contribute/skills/) for the seven engineering skills and [Agent automation](/en/contribute/automation/) for CI and automation boundaries.
