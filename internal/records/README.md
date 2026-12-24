# Internal Records

## Scope & Limits

Records are non-normative, time-bound observations; they never override `spec/**` entities or establish release commitments. Placement and intake rules are owned by [documentation policy](../governance/documentation-policy.md#three-document-classes-and-record-intake).

## Classification index

This directory holds 174 classified files indexed by [record-classification.json](../governance/record-classification.json) and verified by `record-classification.mjs`.

| Category              | Files | Registry status |
| --------------------- | ----- | --------------- |
| active-record         | 8     | active          |
| current-rule          | 8     | superseded      |
| completed-decision    | 19    | archived        |
| historical-experiment | 113   | archived        |
| deprecated-system     | 8     | HISTORICAL      |
| release-evidence      | 16    | archived        |
| temporary-debug-log   | 1     | archived        |
| index                 | 1     | INDEX           |

Legacy pre-frontmatter records carry their status in the registry; records with frontmatter mirror that status in YAML.

## HISTORICAL deprecated-system records

| Record | Marker |
| --- | --- |
| [`2026-04-03-prototype-library-quality-audit.md`](2026-04-03-prototype-library-quality-audit.md) | HISTORICAL |
| [`2026-05-22-spec-entity-scope-governance.zh-CN.md`](2026-05-22-spec-entity-scope-governance.zh-CN.md) | HISTORICAL |
| [`2026-06-27-as-hook-privileged-no-arg-migration-fracture.zh-CN.md`](2026-06-27-as-hook-privileged-no-arg-migration-fracture.zh-CN.md) | HISTORICAL |
| [`2026-07-04-as-hook-state-handle-naming-fracture.zh-CN.md`](2026-07-04-as-hook-state-handle-naming-fracture.zh-CN.md) | HISTORICAL |
| [`2026-07-06-use-focus-roving-deprecation.zh-CN.md`](2026-07-06-use-focus-roving-deprecation.zh-CN.md) | HISTORICAL |
| [`2026-10-10-data-table-header-row-manifest.json`](2026-10-10-data-table-header-row-manifest.json) | HISTORICAL |
| [`2026-11-24-image-preview-buttonless-zoom.md`](2026-11-24-image-preview-buttonless-zoom.md) | HISTORICAL |
| [`2026-11-29-slim-governance-and-gates.md`](2026-11-29-slim-governance-and-gates.md) | HISTORICAL |

## Migrated current-rule records

| Record | Formal rule owner |
| --- | --- |
| [`2026-04-03-dropdown-anatomy-context-record.md`](2026-04-03-dropdown-anatomy-context-record.md) | [owner](../../spec/decisions/D-ANATOMY-FAMILY-DERIVE-0001.yaml) |
| [`2026-04-06-dialog-design.md`](2026-04-06-dialog-design.md) | [owner](../../spec/prototypes/P-BASE-DIALOG.yaml) |
| [`2026-08-26-same-domain-anatomy-relationship-design.md`](2026-08-26-same-domain-anatomy-relationship-design.md) | [owner](../../spec/decisions/D-ANATOMY-REQUIREMENT-EXTENSION-0001.yaml) |
| [`2026-09-05-scroll-end-follow-first-slice.md`](2026-09-05-scroll-end-follow-first-slice.md) | [owner](../../spec/decisions/D-SCROLL-COMPOSED-PROJECTION-0001.yaml) |
| [`2026-10-10-base-slider-value-definition.md`](2026-10-10-base-slider-value-definition.md) | [owner](../../spec/prototypes/P-BASE-SLIDER-VALUES.yaml) |
| [`2026-10-11-slider-values-reconstruction-plan.md`](2026-10-11-slider-values-reconstruction-plan.md) | [owner](../../spec/prototypes/P-BASE-SLIDER-VALUES.yaml) |
| [`2026-11-22-documentation-governance.md`](2026-11-22-documentation-governance.md) | [owner](../governance/documentation-policy.md) |
| [`2026-11-22-regression-baseline-governance.md`](2026-11-22-regression-baseline-governance.md) | [owner](../governance/ci-cd.md) |

## Writing guidance

Follow [documentation policy](../governance/documentation-policy.md#three-document-classes-and-record-intake) for whether content belongs in a formal rule document, a reviewed record, or PR/CI artifacts. Format record frontmatter with valid `kind`, `status`, and `date` per the policy and style checks.
