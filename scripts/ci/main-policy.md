# Apply the main integration policy

Run `scripts/ci/main-policy.sh plan` to see the repository and main PR ruleset differences. The stable gate is `pr-required`, provided by GitHub Actions. Each PR must pass its constituent jobs. Keep the independent DCO integration and main branch lock active.

After the workflow PR has merged, run `scripts/ci/main-policy.sh apply 2500` from a trusted repository administrator session during a quiet settings window. The command checks the introducing PR's exact head and the workflow on main, updates the existing rules in place, restricts repository merge methods and reads the settings back. If a write fails midway, inspect `plan` and rerun `apply` to reconcile. Use `scripts/ci/main-policy.sh verify` for subsequent drift checks. Review separate protections with `gh api repos/Proto-UI/Proto-UI/rules/branches/main` and confirm DCO, deletion and force-push restrictions remain active. Keep credentials on the administrator workstation.
