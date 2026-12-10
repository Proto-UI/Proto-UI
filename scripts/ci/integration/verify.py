#!/usr/bin/env python3
"""Verify a PR merge tree on isolated workers and optionally squash it."""

import argparse
import concurrent.futures
import json
import os
import queue
import socket
import secrets
import shlex
import signal
import threading
import subprocess
import tempfile
import time
from pathlib import Path

from lane import inventory

REPO = "Proto-UI/Proto-UI"
API = "repos/" + REPO
LANES = ["format", *inventory()]
MAC = {"rust-macos", "rust-interop"}


def output(*args, **kwargs):
    return subprocess.check_output(args, text=True, **kwargs).strip()


def api(path, *args):
    return json.loads(output("gh", "api", API + "/" + path, *args))


def candidate(number):
    pr = api(f"pulls/{number}")
    if (
        pr["state"] != "open"
        or pr["base"]["ref"] != "main"
        or not pr["merge_commit_sha"]
    ):
        raise ValueError("An open mergeable PR targeting main is required")
    sha = pr["merge_commit_sha"]
    commit = api(f"git/commits/{sha}")
    parents = [p["sha"] for p in commit["parents"]]
    current_main = api("git/ref/heads/main")["object"]["sha"]
    if parents != [current_main, pr["head"]["sha"]]:
        raise ValueError(
            "GitHub has not prepared a merge of the current main and PR head"
        )
    return (*parents, sha, commit["tree"]["sha"])


def adapter(spec):
    words = shlex.split(spec)
    if words[0] == "macos":
        if len(words) != 2:
            raise ValueError("macos requires a disposable executor program")
        return [words[1]]
    container = [
        "podman",
        "run",
        "--rm",
        "--pull=never",
        "--timeout=7200",
        "--http-proxy=false",
        "-i",
    ]
    if words[0] == "local" and len(words) == 2:
        if socket.gethostname().split(".")[0] != os.environ[
            "WITH_HEAVY_SLOT_HOST"
        ] or output("systemd-detect-virt", "--vm") not in {"kvm", "qemu"}:
            raise ValueError("Local fallback requires the authorized workstation")
        lock = os.environ["WITH_HEAVY_SLOT"]
        return [lock, "7200", *container, "--", words[1], "bash", "-s"]
    if words[0] == "crater" and len(words) == 3:
        return [
            "crater",
            "job",
            "exec",
            words[1],
            "--stdin",
            "--env-mode",
            "container",
            "--",
            *container,
            "--",
            words[2],
            "bash",
            "-s",
        ]
    raise ValueError("Expected local IMAGE, crater JOB IMAGE, or macos PROGRAM")


def verify(binding, linux, mac, directory, lanes):
    base, head, sha, tree = binding
    directory.mkdir(mode=0o700)
    started = time.monotonic()
    run_id = secrets.token_hex(16)
    worker_code = Path(__file__).with_name("lane.py").read_text()

    cancelled = threading.Event()
    active = set()
    mutex = threading.Lock()

    def consume(command, tasks, label):
        results = {}
        while not cancelled.is_set():
            try:
                lane = tasks.get_nowait()
            except queue.Empty:
                return results
            marker = "lane-complete-" + secrets.token_hex(24)
            depth = (
                "--depth=2"
                if lane
                in {"test-plan", "preview", "format", "lockstep-check", "navbar"}
                or lane.startswith("production-browser-")
                else ""
            )
            script = f"""set -euo pipefail
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
git init -q source
cd source
git fetch -q --no-tags {depth} https://github.com/{REPO}.git {sha}
git checkout -q --detach FETCH_HEAD
git update-ref refs/remotes/origin/main {base}
test "$(git rev-parse HEAD)" = {sha}
test "$(git rev-parse 'HEAD^{{tree}}')" = {tree}
python3 - {lane} {base} {head} {sha} {run_id} <<'PYTHON_LANE'
{worker_code}
PYTHON_LANE
printf '%s\\n' {marker}
"""
            begin = time.monotonic()
            with (directory / (lane + ".log")).open("xb") as log:
                try:
                    with mutex:
                        if cancelled.is_set():
                            return results
                        process = subprocess.Popen(
                            command,
                            stdin=subprocess.PIPE,
                            stdout=log,
                            stderr=subprocess.STDOUT,
                            start_new_session=True,
                        )
                        active.add(process)
                    try:
                        process.communicate(script.encode(), timeout=14500)
                        status = process.returncode
                    except subprocess.TimeoutExpired:
                        os.killpg(process.pid, signal.SIGKILL)
                        process.wait()
                        status = 124
                    finally:
                        with mutex:
                            active.discard(process)
                except OSError as error:
                    log.write(str(error).encode())
                    status = 125
            if status == 0:
                with (directory / (lane + ".log")).open("rb") as log:
                    log.seek(0, 2)
                    log.seek(max(0, log.tell() - len(marker) - 2))
                    if not log.read().rstrip().endswith(marker.encode()):
                        status = 1
            results[lane] = dict(
                exit=status,
                executor=label,
                queuedSeconds=round(begin - started, 2),
                durationSeconds=round(time.monotonic() - begin, 2),
            )

        return results

    results = {}
    with concurrent.futures.ThreadPoolExecutor() as pool:
        futures = []
        for names, workers in [
            ([lane for lane in lanes if lane not in MAC], linux),
            (sorted(MAC.intersection(lanes)), [mac] if mac else []),
        ]:
            if not names:
                continue
            tasks = queue.Queue()
            for name in names:
                tasks.put(name)
            futures += [
                pool.submit(
                    consume,
                    adapter(worker),
                    tasks,
                    ("macos" if worker == mac else f"linux-{i + 1}"),
                )
                for i, worker in enumerate(workers)
            ]
        try:
            for future in futures:
                completed = future.result()
                if results.keys() & completed.keys():
                    raise ValueError("Duplicate lane")
                results.update(completed)
        except BaseException:
            cancelled.set()
            with mutex:
                for process in active:
                    try:
                        os.killpg(process.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
            raise
    receipt = dict(
        runId=run_id,
        base=base,
        head=head,
        commit=sha,
        tree=tree,
        lanes=results,
        elapsedSeconds=round(time.monotonic() - started, 2),
        pending=sorted(set(LANES) - set(results)),
    )
    (directory / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    if set(results) != set(lanes) or not all(r["exit"] == 0 for r in results.values()):
        raise SystemExit("Incomplete or failed verification. Inspect " + str(directory))


def message(number, generated, requested):
    trailers = []
    commits = json.loads(
        output(
            "gh",
            "api",
            "--paginate",
            "--slurp",
            API + f"/pulls/{number}/commits?per_page=100",
        )
    )
    for page in commits:
        for entry in page:
            commit = entry["commit"]
            trailers.append(
                "Co-authored-by: {name} <{email}>".format(**commit["author"])
            )
            prior = output(
                "git", "interpret-trailers", "--parse", input=commit["message"]
            )
            trailers.extend(
                line
                for line in prior.splitlines()
                if line.partition(":")[0].lower()
                in {"co-authored-by", "signed-off-by", "generated-by", "requested-by"}
            )
    signer = output("git", "var", "GIT_COMMITTER_IDENT").rsplit(" ", 2)[0]
    trailers.extend(
        [
            "Generated-by: " + generated,
            "Requested-by: " + requested,
            "Signed-off-by: " + signer,
        ]
    )
    if any("\n" in line or "\r" in line for line in trailers):
        raise ValueError("Invalid trailer value")
    return "\n".join(dict.fromkeys(trailers))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pr", type=int)
    parser.add_argument("--linux", action="append", required=True, metavar="ADAPTER")
    parser.add_argument("--macos", metavar="PROGRAM")
    parser.add_argument(
        "--lane",
        action="append",
        choices=LANES,
        help="diagnostic subset, disables merge",
    )
    parser.add_argument("--merge", action="store_true")
    parser.add_argument("--generated-by")
    parser.add_argument("--requested-by")
    args = parser.parse_args()
    lanes = args.lane or LANES
    if (args.lane and args.merge) or len(set(lanes)) != len(lanes):
        parser.error("Partial or duplicate verification cannot authorize a merge")
    if MAC.intersection(lanes) and not args.macos:
        parser.error("Native macOS lanes require --macos PROGRAM")
    if args.merge and not (args.generated_by and args.requested_by):
        parser.error(
            "--merge requires truthful --generated-by and --requested-by values"
        )
    identities = []
    for worker in args.linux:
        words = shlex.split(worker)
        if len(words) == 2 and words[0] == "local":
            identities.append(("local",))
        elif len(words) == 3 and words[0] == "crater":
            identities.append(tuple(words[:2]))
        else:
            parser.error("Expected a Linux executor")
    if len(set(identities)) != len(identities):
        parser.error("Duplicate Linux executor")
    directory = Path(tempfile.mkdtemp(prefix="proto-integration-"))
    print(directory, flush=True)
    binding = candidate(args.pr)
    mac = "macos " + shlex.quote(args.macos) if args.macos else None
    verify(binding, args.linux, mac, directory / "candidate", lanes)
    if candidate(args.pr) != binding:
        raise SystemExit("Base or head changed during verification. Start again.")
    if args.merge:
        body = message(args.pr, args.generated_by, args.requested_by)
        merged = api(
            f"pulls/{args.pr}/merge",
            "-X",
            "PUT",
            "-f",
            "merge_method=squash",
            "-f",
            "sha=" + binding[1],
            "-f",
            "commit_message=" + body,
        )
        actual = api("git/commits/" + merged["sha"])
        parents = [p["sha"] for p in actual["parents"]]
        print("Merged", actual["sha"], flush=True)
        if parents != [binding[0]] or actual["tree"]["sha"] != binding[3]:
            print(
                "Base or tree changed at merge. Rechecking integrated revision.",
                flush=True,
            )
            verify(
                (parents[0], binding[1], actual["sha"], actual["tree"]["sha"]),
                args.linux,
                mac,
                directory / "integrated",
                LANES,
            )


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    main()
