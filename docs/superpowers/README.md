# Design records

[`specs/`](specs/) contains retained earlier design records referenced by current catalog entities and package notices. Its `specs/` child is distinct from the machine-governed [`spec/` catalog](../../spec/README.md).

## Read a record

1. Identify the record's date, named Issue or PR, source revision and original status.
2. Follow replacement notices and the applicable catalog entity's lifecycle, criteria and relations.
3. Start current contribution work from [`AGENTS.md`](../../AGENTS.md) and the current task.

## Maintain the history

Record new engineering direction under [`internal/records/`](../../internal/records/README.md), and update the applicable catalog or maintained guidance through its normal review process. See the [documentation policy](../../internal/governance/documentation-policy.md) for placement and retirement rules.

Before moving or retiring any source, search its repository-relative path in `spec/`, `internal/coverage-matrices/`, code and other documentation. For example:

```sh
rg -n -F 'docs/superpowers/specs/2026-08-12-base-radio-group-semantic-design.md' spec internal packages apps
```
