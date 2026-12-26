<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Sub-agent delegation

- For simple, routine Git operations (such as `git status`, `git commit`, and `git push`), always delegate execution to the cheapest available sub-agent/model. The primary agent should provide the requested scope and review the result.

## Approval for new technology

Before introducing any technology the project does not already use, explain the proposal and ask the user. Wait for explicit approval before implementing, adding, or configuring it. This applies to new libraries, frameworks, databases, and external services, including free options. Approval to implement a feature does not by itself approve a new technology.

## Shared PR review rule

Read and follow [the shared CodeRabbit PR review rule](.agents/rules/shared/coderabbit.md) when creating or updating a pull request.

Source: [Agent Ops canonical rule](https://github.com/altsun/agent-ops/blob/6f0c8fcab073060cee64319b3311d4fd50867c1f/catalog/rules/core/coderabbit.md).

## Shared verification and independent reviewer rule

Read and follow [the shared verification and independent reviewer rule](.agents/rules/shared/verification.md) when working on changes and reviewing pull requests.

Source: [Agent Ops canonical rule](https://github.com/altsun/agent-ops/blob/7eab7d8c434f9c68a3164d7cdfd50f1403964bd0/catalog/rules/core/verification.md).
