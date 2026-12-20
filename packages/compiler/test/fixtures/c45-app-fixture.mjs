import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const fixtureDir = new URL('./authoring-app-records/', import.meta.url);

export const C45_RULES_V1 = readFileSync(new URL('rules.ts.txt', fixtureDir), 'utf8');
export const C45_APP_SOURCE = readFileSync(new URL('app.proto.ts.txt', fixtureDir), 'utf8');

/**
 * Mutate the ONE shared validation rule in `rules.ts` (required title tag + minimum priority).
 * Recompiling the untouched `app.proto.ts` against this single edit must change both React and
 * GPUI application behavior identically.
 */
export function mutateSharedRuleToV2(source = C45_RULES_V1) {
  const withTag = source.replace(
    "export const REQUIRED_TITLE_TAG = '[spec]';",
    "export const REQUIRED_TITLE_TAG = '[ship]';"
  );
  const withMin = withTag.replace(
    'export const MIN_PRIORITY = 1;',
    'export const MIN_PRIORITY = 3;'
  );
  if (withTag === source || withMin === withTag) {
    throw new Error('Shared rule mutation did not match expected constants in rules.ts');
  }
  return withMin;
}

export const C45_RULES_V2 = mutateSharedRuleToV2(C45_RULES_V1);

export function materializeC45AppSources(root, { rules = C45_RULES_V1 } = {}) {
  const srcDir = path.join(root, 'src');
  mkdirSync(srcDir, { recursive: true });
  const rulesPath = path.join(srcDir, 'rules.ts');
  const appPath = path.join(srcDir, 'app.proto.ts');
  writeFileSync(rulesPath, rules, 'utf8');
  writeFileSync(appPath, C45_APP_SOURCE, 'utf8');
  return { rulesPath, appPath };
}

/**
 * Independent expected trace shared across both React and GPUI native consumers.
 * Every assertion in both hosts verifies against these exact shared inputs and outcomes.
 */
export const C45_EXPECTED = {
  initialRows: 'rec-1,rec-2',
  addedRow: { id: 'rec-3', label: '[spec] Gamma' },
  afterAddRows: 'rec-1,rec-2,rec-3',
  afterRemoveRows: 'rec-1,rec-3',
  initialRecord: {
    id: 'rec-1',
    title: '[spec] Alpha',
    priority: 2,
    status: 'active',
  },
  // Draft without the required tag: rejected by rules.ts v1 without invoking saveRecord.
  invalidNoTagDraft: {
    title: 'Plain title',
    priority: 2,
    status: 'active',
    expectedCode: 'missing-tag',
    expectedMessageV1: 'Title must contain [spec]',
  },
  // Draft valid under rules.ts v1, but REJECTED by rules.ts v2 (both tag and min priority change).
  crossRuleProbeDraft: {
    title: '[spec] Release plan',
    priority: 2,
    status: 'active',
    v1SavedSummary: 'rec-1:[spec] Release plan[P2/active]',
    v2ExpectedCode: 'missing-tag',
    v2ExpectedMessage: 'Title must contain [ship]',
  },
  // Draft with v2 tag but priority 2: rejected by rules.ts v2 MIN_PRIORITY = 3.
  v2LowPriorityDraft: {
    title: '[ship] Release plan',
    priority: 2,
    status: 'active',
    expectedCode: 'priority-range',
    expectedMessage: 'Priority out of range',
  },
  // Draft valid under rules.ts v2.
  v2ValidDraft: {
    title: '[ship] Release plan',
    priority: 4,
    status: 'active',
    expectedSummary: 'rec-1:[ship] Release plan[P4/active]',
  },
  conflictFailure: {
    code: 'conflict',
    message: 'Version mismatch; retry save',
  },
};
