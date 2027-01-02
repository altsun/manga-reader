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

Source: [Agent Ops canonical rule](https://github.com/altsun/agent-ops/blob/16f31278cfba635fb4770d369ee252f9edb7d95c/catalog/rules/core/verification.md).

## Reviewer designations

Generated from `catalog/agents.yaml`; edit that source, not this section.
Use the creating agent's stable `agent:<slug>` attribution as the key.

- Default for agents without an entry: `gpt-6.2-astra`.
- `deepseek` (DeepSeek): reviewer model `deepseek-flash`.
- `mana` (Mana): reviewer model `gpt-6.2-astra`.

Source: [Agent Ops reviewer registry](https://github.com/altsun/agent-ops/blob/16f31278cfba635fb4770d369ee252f9edb7d95c/catalog/agents.yaml).

## Shared agent-created pull request attribution

Read and follow [the shared PR attribution rule](.agents/rules/shared/pr-attribution.md) when creating a pull request.

Source: [Agent Ops canonical attribution section](https://github.com/altsun/agent-ops/blob/375b4d6ef149fd72670e6fec854d3d3aefab9951/catalog/rules/core/git.md#agent-created-pull-request-attribution).

## Shared agent-created issue attribution

Read and follow [the shared issue attribution rule](.agents/rules/shared/pr-attribution.md#agent-created-issue-attribution) when creating an issue, including the preceding PR attribution section in that file. It uses the same GitHub attribution labels as for PRs, preserves existing task labels, and requires exact issue readback. Missing or uncertain attribution is HOLD, not success.

Source: [Agent Ops canonical issue attribution section](https://github.com/altsun/agent-ops/blob/2415ba5ff57e52eb5e72416fa6374fae5c8cb8e7/catalog/rules/core/git.md#agent-created-issue-attribution).

## Shared merge-commit and post-merge governance (Phase 1)

Read and follow [the shared merge and cleanup governance sections](.agents/rules/shared/merge-cleanup-governance.md).
This adoption is limited to merge-commit governance and read-only cleanup
preview. Preserve all real refs and worktrees; **no operational cleanup,
automatic branch deletion, cleanup task, executor or hook installation**.
Phase 2 remains HOLD under Agent Ops #309; overall #288 remains open.
Repository merge settings and protected-branch rules require separate
authorized, verified changes; this file does not make or authorize them.
All existing attribution, verification and independent review rules remain in effect.

Pinned canonical sections: [Merge commits](https://github.com/altsun/agent-ops/blob/320b1385ca3cde6140c07b17b60bebab3d491efb/catalog/rules/core/git.md#merge-commits-required)
and [Post-merge cleanup](https://github.com/altsun/agent-ops/blob/320b1385ca3cde6140c07b17b60bebab3d491efb/catalog/rules/core/git.md#post-merge-cleanup).
See the [offline adoption evidence](verification/shared-rule-merge-cleanup-adoption/README.md).
