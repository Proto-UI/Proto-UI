---
name: pui-worktree
description: Create and maintain low-I/O Proto UI worktrees on any development machine, with sparse checkout, safe handoff, and cleanup.
---

# Proto UI worktrees across independent machines

## Ownership boundary

A checkout, worktree registration, package directory, build output, cache and uncommitted file belong to the machine that owns them. Never assume that another contributor or agent can access a local path. The remote repository, a published branch, a commit, a checksum-bound patch or a deliberately published artifact is the handoff boundary.

Keep a canonical checkout free of task edits when it is used as an object and ref source. Give each task its own local branch and worktree. When the canonical checkout is on another machine or is inaccessible, create a machine-local clone from the remote repository.

## Create a low-I/O worktree

For a large repository, avoid a full checkout in `/tmp`.

```sh
git clone --filter=blob:none --no-checkout <remote-url> <repo>
git -C <repo> fetch origin main
git -C <repo> worktree add --no-checkout <worktree> -b <task-branch> origin/main
git -C <worktree> sparse-checkout init --cone
git -C <worktree> sparse-checkout set packages/<area> apps/www/test/<area>
git -C <worktree> checkout
```

If a local canonical object source exists, use `git worktree add --no-checkout` directly. Record the machine, worktree path, branch, base SHA and sparse paths in the handoff.

Before materializing files, measure the target filesystem.

```sh
df -h <worktree-parent>
df -i <worktree-parent>
git -C <worktree> rev-parse HEAD
git -C <worktree> diff-files --name-only
git -C <worktree> ls-files --others --exclude-standard
```

Use `git diff-files` and `git ls-files` for bounded dirtiness checks in partial clones. A broad `git status`, `find` or `du` can fetch blobs or walk generated evidence and create avoidable I/O.

## Object storage and dependencies

Git worktrees share repository objects automatically. Reflinks and copy-on-write are optional filesystem capabilities. Probe them before relying on them. When reflinks are unavailable, sparse checkout gives the predictable reduction.

A shared pnpm store may reduce dependency copies when pnpm supports that layout. Hardlinked dependency files must remain immutable from the task's point of view. Do not hardlink mutable source files. Do not share a writable `node_modules`, build target or generated-output directory between active tasks. Prefer a shared package store and task-local build outputs.

## Cross-machine handoff

The owner of a worktree commits and pushes its branch. The receiving machine verifies the remote commit and materializes its own worktree. A patch is acceptable when the branch is unavailable, but it must include the base SHA and a checksum.

Never inspect, clean, reset or delete a worktree on another machine by guessing its path. Fetch its branch or apply its checksum-bound patch into a local worktree instead.

## Cleanup

Remove a worktree only after all conditions hold.

- The branch or patch is published and read back from the intended remote.
- Required evidence has moved to its designated evidence repository.
- No process has the worktree as its current directory or holds a file descriptor there.
- The worktree contains no unrelated user changes.

Then run `git worktree remove <worktree>` from the owning clone and `git worktree prune`. If ownership is unclear, preserve the worktree and report its exact path and branch.
