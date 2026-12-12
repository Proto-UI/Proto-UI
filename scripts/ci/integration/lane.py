"""Run one existing regression job inside a disposable executor."""

import base64
import gzip
import json
import os
import platform
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import yaml


def inventory():
    singles = {
        "ci": [
            "ci-config-audit",
            "internal-docs-lint",
            "lockstep-check",
            "public_package_plan",
            "test-plan",
            "type-check",
            "rust",
            "rust-macos",
            "rust-interop",
            "test-governance",
            "release-scan",
            "release-stage",
            "release-consumer-react",
            "cli-smoke",
        ],
        "ci-production-suites": ["production-liquid-elevation", "production-search"],
        "package-budget-evidence": ["whole-entry-budgets"],
        "ci-built-navigation": ["navigation"],
        "ci-bootstrap-navbar": ["navbar"],
        "material-source-specializer": ["source-and-host"],
        "shadcn-style-source": ["inspect-source"],
        "effect-graph-model": ["inspect-models"],
        "intranet-preview-checks": ["preview"],
    }
    lanes = {job: (file, job, "", 0) for file, jobs in singles.items() for job in jobs}
    for job, total in [
        ("test-general", 4),
        ("test-browser", 22),
        ("production-browser", 6),
    ]:
        for index in range(1, total + 1):
            workflow = "ci-production-suites" if job == "production-browser" else "ci"
            lanes[f"{job}-{index}"] = workflow, job, index, total
    return lanes


def main(lane, base, head, sha, run_id):
    native = lane in ("rust-macos", "rust-interop")
    if platform.system() != ("Darwin" if native else "Linux"):
        raise ValueError("Wrong operating system for " + lane)
    root = Path.cwd()
    tmp = Path(tempfile.mkdtemp())
    env_file = tmp / "env"
    env_file.touch()
    env = dict(
        os.environ,
        PROTO_UI_INTEGRATION_EXECUTOR="developer",
        GITHUB_ENV=str(env_file),
        GITHUB_OUTPUT=str(tmp / "output"),
        GITHUB_WORKSPACE=str(root),
        GITHUB_SHA=sha,
        PROTO_UI_INTEGRATION_RUN_ID=run_id,
        RUNNER_TEMP=str(tmp),
        CI="true",
        PROTO_PNPM_VERSION="10.32.1",
        COREPACK_ENABLE_PROJECT_SPEC="0",
    )
    if (lane.startswith("test-general-") or lane == "test-governance") and Path(
        "/opt/proto-packages/manifest.json"
    ).is_file():
        env["PROTO_UI_PACKAGE_ARTIFACT"] = "/opt/proto-packages"
    subprocess.run(
        ["node", "-e", "if(process.versions.node.split('.')[0]!=='24')process.exit(1)"],
        check=True,
    )
    if lane in {"format", "material-lint"}:
        subprocess.run(
            ["corepack", "pnpm@10.32.1", "install", "--frozen-lockfile"], check=True
        )
        task = (
            ["exec", "prettier", "--check", "."]
            if lane == "format"
            else ["test:material-composition-lint"]
        )
        subprocess.run(["corepack", "pnpm@10.32.1", *task], check=True)
        return
    workflow, job, index, total = inventory()[lane]
    spec = yaml.safe_load((root / f".github/workflows/{workflow}.yml").read_text())[
        "jobs"
    ][job]
    phase = job.removeprefix("test-")
    expressions = {
        "github.event_name": "pull_request",
        "github.event.pull_request.base.sha || github.event.before": base,
        "job.status": "success",
        "runner.temp": str(tmp),
        "github.workspace": str(root),
        "github.event.pull_request.head.sha || github.sha": sha,
        "needs.cycle-plan.outputs.spec_base": base,
        "github.event_name == 'pull_request' && github.event.pull_request.base.sha || github.sha": base,
        "github.event_name == 'pull_request' && github.event.pull_request.head.sha || github.sha": head,
        "github.event_name == 'pull_request' && github.sha || ''": sha,
        "matrix.shard": str(index)
        if job == "production-browser"
        else f"{index}/{total}",
        "matrix.slot": f"{phase}-{index}-of-{total}",
        "strategy.job-total": str(total),
    }

    def expand(value):
        return re.sub(r"\$\{\{\s*(.*?)\s*\}\}", lambda m: expressions[m[1]], str(value))

    env.update({k: expand(v) for k, v in spec.get("env", {}).items()})
    outcomes = {}
    expressions["toJSON(steps)"] = "{}"
    executed = 0
    for step in spec["steps"]:
        action = step.get("uses", "").split("@")[0]
        if action.startswith("actions/cache") or action in (
            "actions/upload-artifact",
            "actions/checkout",
            "actions/setup-node",
        ):
            continue
        if action == "./.github/actions/setup-pnpm":
            args = ["corepack", "pnpm@10.32.1", "install", "--frozen-lockfile"]
            if step.get("with", {}).get("ignore-scripts") == "true":
                args.append("--ignore-scripts")
            inputs = step.get("with", {})
            if inputs.keys() - {"filter", "ignore-scripts", "activate-corepack"}:
                raise ValueError("Unmapped pnpm inputs")
            if inputs.get("filter"):
                args.extend(["--filter", inputs["filter"]])
            subprocess.run(args, env=env, check=True)
            continue
        if step.get("if") == "failure()":
            continue
        if action or ("if" in step and step["if"] != "always()"):
            raise ValueError(f"Unmapped step {step}")
        step_env = env | {k: expand(v) for k, v in step.get("env", {}).items()}
        if not step["run"].strip():
            raise ValueError("Empty run step")
        if step.get("name") != "Record terminal producer outcome":
            executed += 1
        subprocess.run(
            ["bash", "-euo", "pipefail", "-c", expand(step["run"])],
            check=True,
            env=step_env,
            cwd=root / step.get("working-directory", "."),
        )
        if job in {"navbar", "production-browser"} and step.get("name") == (
            "Disable Astro dev toolbar for clean browser captures"
        ):
            env["PROTO_UI_INTEGRATION_STYLE_RECEIPT"] = str(tmp / "website-styles.json")
            subprocess.run(
                ["node", "scripts/ci/integration/prepare-website.mjs"],
                env=env,
                check=True,
            )
        if "id" in step:
            outcomes[step["id"]] = {"outcome": "success"}
            expressions["toJSON(steps)"] = json.dumps(outcomes)
        for line in env_file.read_text().splitlines():
            key, value = line.split("=", 1)
            env[key] = value
        env_file.write_text("")
    if not executed:
        raise ValueError("No verification commands in " + job)
    if job == "production-browser" and spec["strategy"]["matrix"]["shard"] != list(
        range(1, total + 1)
    ):
        raise ValueError("Production shard inventory changed")
    if job == "test-plan":
        matrices = dict(
            line.split("=", 1) for line in (tmp / "output").read_text().splitlines()
        )
        for key, phase in [("matrix", "browser"), ("general_matrix", "general")]:
            actual = [row["shard"] for row in json.loads(matrices[key])["include"]]
            expected = [
                f"{i}/{n}"
                for _, name, i, n in inventory().values()
                if name == "test-" + phase
            ]
            if actual != expected:
                raise ValueError("Runtime shard inventory changed for " + phase)

    if env.get("PROTO_UI_RUNTIME_SLOT"):
        receipt = (tmp / "runtime-ci" / "receipt.json").read_bytes()
        print(
            "runtime-receipt="
            + base64.b64encode(gzip.compress(receipt)).decode("ascii")
        )


if __name__ == "__main__":
    main(*sys.argv[1:])
