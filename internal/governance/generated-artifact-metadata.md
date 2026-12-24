# Generated artifact and fixture metadata

This file owns the field meanings and matching rules for generated artifacts and test fixtures. Spec semantic authority still belongs to [spec](../../spec/README.md); release tier membership belongs to [launch package policy](launch-package-policy.md). Machine records live in [artifact-metadata.json](artifact-metadata.json) and are enforced by `scripts/ci/artifact-metadata.mjs`.

## Commands

```sh
corepack pnpm@10.32.1 -s check:artifact-metadata
node scripts/ci/artifact-metadata.mjs --json "$TMPDIR/artifact-metadata.json"
```

Exit codes match `package-hygiene`: `0` clean, `1` rule violations, `64` usage or input error.

## Rule matching

Both `generatedRules` and `fixtureRules` match by repo-relative POSIX paths:

- `paths` lists exact files and outranks every `pathPrefixes` match. Every `paths` entry must exist (for committed files) and match the target set.
- `pathPrefixes` lists literal prefixes. Among matching prefixes the longest wins.
- `excludePaths` lists exact paths exempt from a rule's prefixes (used for a hand-written barrel inside a generated directory such as `src/icons/index.ts`).
- If two different rules tie at the highest specificity for one file, the check fails with `ambiguous-rule-match` instead of guessing.
- Every rule must match at least one candidate (`unused-rule`), so deleting or moving files cannot leave dead entries behind.

## Generated artifact fields

Every generated file detected by `isGeneratedContent` or listed in a committed rule's `paths` must belong to exactly one generated rule. Every rule declares:

| Field | Meaning | Enforcement |
| --- | --- | --- |
| `command` | Command that regenerates the artifacts | Must name an existing repo file, an existing package script after `pnpm run`/`-s`, or a `cargo` command; `echo`/`true` placeholders are rejected |
| `inputs` | Non-empty array of source data files or entities read by the generator | Non-empty string array |
| `version` | Source data version or exact revision basis (locked dependency version, upstream commit, or pinned git revision basis) | Non-empty string; never omit version context |
| `committed` | Whether the outputs belong in Git (`true`) or are local build/projection outputs (false) | Verified against `git ls-files` in both directions |
| `manualEdit` | Whether humans may edit outputs by hand | Must be `false`; edit inputs and run `command` instead |
| `checkCommand` | Command that verifies the artifacts or their invariants | Same target-existence checks as `command` |

Supplementary field `checkKind` labels what `checkCommand` proves:

- `freshness`: byte comparison (`--check`) against current sources.
- `invariant-test`: an existing automated test verifying schema, consumer, or consistency invariants of the artifact (used where a generator has no byte `--check` flag). Generators without `--check` should prefer adding a byte comparison when touched.
- `toolchain-locked`: toolchain lock verification (such as `cargo metadata --locked` for `Cargo.lock`).

For `committed: false` rules, every listed `paths` file must also be covered by `.gitignore` (`git check-ignore`), so local generation never dirties `git status`. Rules with `pathPrefixes` on committed rules must only span real generated files; hand-written files inside such directories belong in `paths` of their own rule or `excludePaths`.

Already-enforced freshness checks in `pr-typecheck` (`check:lucide-icons`, `check:styles:preset`) are not repeated; the metadata CI step runs freshness checks that were previously missing from that lane.

## Fixture fields

A tracked file is a fixture candidate when it is:

- inside a `fixtures/` or `__fixtures__/` directory and not a `*.test.*` / `*.spec.*` test or `package.json`;
- a file under `packages/compiler/test/golden/baseline/` (snapshot bytes and index);
- a non-test, non-Markdown file with `fixture` in its basename outside `internal/governance/` and `.github/`, excluding `generate-*` generator scripts.

Every fixture candidate must belong to one fixture rule declaring:

| Field | Meaning | Rule |
| --- | --- | --- |
| `behavior` | What concrete behavior the fixture verifies (at least 16 characters, specific to the files) | Required non-empty string |
| `productLayer` | Owning product layer | One of `compiler`, `spec`, `runtime`, `adapter`, `prototypes`, `docs-site`, `native-gpui`, `governance-tooling`, `release-tooling`, `benchmarks` |
| `permanentContract` | Whether it pins a normative spec or cross-language protocol/ABI contract (versus internal regression scaffolding updated when behavior intentionally changes) | Boolean; `true` forbids `deletable: true` |
| `deletable` | Whether it can be removed now without editing any non-fixture code | Boolean; `true` requires zero non-fixture code references to its full filename, verified by scanning code files |
| `requiresBrowser` | Whether executing the fixture itself needs a real browser runtime (pages, mounted DOM components, browser probe inputs), versus data/modules read by Node tests | Boolean |
| `generatorInput` | Whether the fixture serves only as input to a generator/extractor rather than also acting as a direct test expectation or test input | Boolean |

## Orphan and uninformative fixtures

Fixtures without a clear behavior or without consumers do not get blank entries: describe what the bytes actually contain, set `deletable: true` only after verifying zero non-fixture code references, and remove them in a focused cleanup PR. Adding a fixture directory or generator output requires classifying it in `artifact-metadata.json` in the same PR; CI blocks unclassified files and rules that match nothing.
