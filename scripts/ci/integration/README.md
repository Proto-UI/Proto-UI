# Verify a squash into main

Run `verify.py` from a reviewed checkout on the developer workstation. The controller needs Python 3.10+, PyYAML, Git and an authenticated `gh`. It reads the PR head, current main, and GitHub's candidate merge commit. The worker must check out that exact commit and verify its tree. If GitHub still reports an older main, refresh the PR merge ref before starting. A changed main or head invalidates the run.

## Linux workers

Prepare an x86-64 CPU worker with rootless Podman and public HTTPS access to the repository, package registries and toolchain mirrors. Build the supplied image from a trusted checkout. Use the site's existing heavy-slot wrapper for image builds and runs on the authorized local build VM. Set `WITH_HEAVY_SLOT` to the absolute wrapper path and `WITH_HEAVY_SLOT_HOST` to the authorized VM's short hostname from your site configuration. On that VM run:

```sh
"$WITH_HEAVY_SLOT" 7200 podman build -t localhost/proto-integration:node24 \
  -f scripts/ci/integration/Containerfile scripts/ci/integration
python3 scripts/ci/integration/verify.py "$PR" \
  --linux 'local localhost/proto-integration:node24' --lane test-plan
```

For optional Crater execution, provision disposable CPU jobs within the available tenant quota, prepare the same image on each, and check `crater job exec JOB -- podman info` from the controller. Use credential-free workers without host mounts, service-account token mounts or access to infrastructure metadata. Configure network isolation at the worker boundary. The controller forwards source coordinates and the lane script on standard input. Each lane runs in a fresh container with its own writable filesystem. Reclaim only the CPU jobs allocated for this run after checking for running containers. The local wrapper holds its slot for the complete container lifetime.

```sh
python3 scripts/ci/integration/verify.py "$PR" \
  --linux "crater $CPU_JOB_A $IMAGE" --linux "crater $CPU_JOB_B $IMAGE" \
  --macos "$DISPOSABLE_MAC_EXECUTOR"
```

The macOS executable reads a shell script on stdin, runs it on a fresh GUI-capable macOS guest, returns its exit status and tears it down. Provide Git, Node 24, Corepack/pnpm 10.32.1, PyYAML, Rust and Xcode there. The Rust accessibility and GPUI interop jobs use the same commands as the scheduled regression. Use `--lane` repeatedly for focused diagnostics. A full run requires both macOS jobs.

The Navbar and production browser lanes run the website style generator once before browser startup. Each owned server checks the preparation receipt against its source tree, generation inputs and output bytes before serving.

## Share the package build

General shards and the governance lane can consume one package build per candidate. From a reviewed checkout, obtain the integration SHA, build the candidate image on an authorized CPU worker, and retain its immutable image ID. The producer compiles every public package and records the candidate commit, tree, platform, architecture, Node, pnpm, TypeScript, lockfile and every output digest. Consumers copy outputs from the image-owned layer, verify their contents, and rerun the public export and JavaScript import checks. Other lanes retain their own setup.

```sh
CANDIDATE=$(gh api "repos/Proto-UI/Proto-UI/pulls/$PR" --jq '.merge_commit_sha')
"$WITH_HEAVY_SLOT" 7200 podman build --pull=never \
  --build-arg CANDIDATE="$CANDIDATE" -t "localhost/proto-packages:$CANDIDATE" \
  -f scripts/ci/integration/Containerfile.packages scripts/ci/integration
IMAGE=$(podman image inspect --format '{{.Id}}' "localhost/proto-packages:$CANDIDATE")
python3 scripts/ci/integration/verify.py "$PR" --linux "local $IMAGE" --macos "$DISPOSABLE_MAC_EXECUTOR"
```

For multiple workers, transfer the same OCI image with `podman save --format oci-archive` and `podman load` through private storage approved for the run. Verify the image ID on each worker before dispatch. Each container writes only to its own overlay. The ordinary toolchain image builds packages separately inside each lane.

## Results and merge

The controller prints a private temporary directory with a log per lane and `receipt.json`. The receipt records the exact base, head, commit, tree, logical executor, lane dispatch delay and elapsed time. Dispatch delay measures the local queue. Lane duration includes executor startup, slot acquisition, checkout and execution. An empty log, missing final marker, nonzero exit or missing lane fails the run. The runtime plan checks the browser/general shard inventory and each Vitest producer validates its suite selection. Once all runtime producers succeed, the controller sends their compressed receipts to a fresh container. The same runtime gate used by scheduled CI checks suite coverage, duplicate suites and receipt context. A missing or malformed receipt fails the aggregate check. Formatting and material-composition lint run independently.

To squash after a complete run, append `--merge --generated-by "$ACTUAL_GENERATOR" --requested-by "$ACTUAL_REQUESTER"`. Set your real Git committer identity and verify that you can sign the DCO. The controller preserves author credits and existing provenance and sign-off trailers. It rechecks main and the PR head, supplies the verified head to the squash API, and compares the returned commit's parent and tree. A base race at the merge endpoint triggers another full verification of the integrated tree. Inspect the receipt and coordinate a fix or revert for any failed post-merge verification. The GitHub repository continues to apply its configured review and protection rules.
