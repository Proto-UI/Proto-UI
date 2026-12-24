// Compiler 99 Stage 4 — C45 Application Toolchain:
// Same-source Context/owned-async Tabs + List/Detail/Edit + typed loader/saver +
// failure recovery + leave-during-pending-request cancellation + build/run/watch/package
// across React and GPUI, proving a single shared-rule edit updates both targets identically.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  build as appBuild,
  check as appCheck,
  loadProject,
  watch as appWatch,
} from '../../app/src/index.ts';
import { runCli as runAppCli } from '../../app/src/cli.ts';
import {
  C45_EXPECTED,
  C45_RULES_V1,
  C45_RULES_V2,
  materializeC45AppSources,
} from './fixtures/c45-app-fixture.mjs';
import { findRustTool, isRustToolsRequired, resolveRustTools } from './fixtures/rust-tools.mjs';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const compilerCli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const appCli = fileURLToPath(new URL('../../app/src/cli-entry.mjs', import.meta.url));
const gpuiSupportPath = fileURLToPath(new URL('../support/gpui/', import.meta.url));
const gpuiSeedLock = fileURLToPath(new URL('../../../native/gpui/Cargo.lock', import.meta.url));
const tabsExample = readFileSync(
  path.join(repoRoot, 'internal/compiler/examples/context-owned-async-tabs.proto.ts.txt'),
  'utf8'
);
const badgeExample = readFileSync(
  path.join(repoRoot, 'internal/compiler/examples/readonly-badge.proto.ts.txt'),
  'utf8'
);

const GPUI_SDK_REPO = 'https://github.com/zed-industries/zed';
const GPUI_SDK_REV = '62e5991dd0f0c8a3af8d5e7e9c4652490d468db8';

/** The module of the application's Context key. Its GPUI users name it as their sibling. */
const WORKSPACE_CTX_MODULE = 'WORKSPACE_CTX_bea75530';

const sharedOutputs = (units) =>
  units
    .filter((unit) => unit.shared)
    .map((unit) => path.basename(unit.output))
    .sort();

function shellWord(value) {
  return process.platform === 'win32'
    ? `"${value.replaceAll('"', '""')}"`
    : `'${value.replaceAll("'", `'\\''`)}'`;
}

function linkNodeModule(root, name, sourceDir) {
  const dest = path.join(root, 'node_modules', name);
  mkdirSync(path.dirname(dest), { recursive: true });
  symlinkSync(sourceDir, dest, 'dir');
}

function createWorkspace(t, prefix, { withReactDeps = false } = {}) {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  const root = path.join(base, 'app');
  mkdirSync(root, { recursive: true });
  t.after(() => rmSync(base, { recursive: true, force: true }));
  linkNodeModule(root, '@proto.ui/app', path.join(repoRoot, 'packages/app'));
  linkNodeModule(root, '@proto.ui/compiler', path.join(repoRoot, 'packages/compiler'));
  if (withReactDeps) {
    for (const pkg of [
      'react',
      'react-dom',
      '@types/react',
      '@types/react-dom',
      'typescript',
      'esbuild',
      'happy-dom',
    ]) {
      linkNodeModule(root, pkg, path.dirname(require.resolve(`${pkg}/package.json`)));
    }
  }
  writeJson(path.join(root, 'tsconfig.json'), {
    compilerOptions: {
      paths: {
        '@proto.ui/core/authoring': ['./node_modules/@proto.ui/compiler/prelude/authoring.d.ts'],
      },
    },
  });
  return root;
}

function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function writeManifest(root, config, file = 'proto.config.ts') {
  writeFileSync(
    path.join(root, file),
    `import { defineConfig } from '@proto.ui/app';\n\nexport default defineConfig(${JSON.stringify(config, null, 2)});\n`,
    'utf8'
  );
}

async function runPui(root, ...args) {
  const io = { stdout: '', stderr: '' };
  const status = await runAppCli(args, {
    cwd: root,
    stdout: { write: (chunk) => void (io.stdout += chunk) },
    stderr: { write: (chunk) => void (io.stderr += chunk) },
  });
  return { status, ...io };
}

function createInbox() {
  const items = [];
  let cursor = 0;
  let wake = () => {};
  return {
    items,
    push(item) {
      items.push(item);
      wake();
    },
    async next(matches = () => true, ms = 30_000) {
      const deadline = AbortSignal.timeout(ms);
      for (;;) {
        while (cursor < items.length) {
          const item = items[cursor++];
          if (matches(item)) return item;
        }
        await new Promise((resolve, reject) => {
          wake = resolve;
          deadline.addEventListener(
            'abort',
            () =>
              reject(
                new Error(
                  `Timed out after ${ms} ms waiting for watch event. Seen: ${JSON.stringify(items)}`
                )
              ),
            { once: true }
          );
        });
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Standalone React consumer templates (strict TS + esbuild packaging + happy-dom runner)

const REACT_RECORD_STORE_TS = `export type RecordItem = {
  readonly id: string;
  readonly priority: number;
  readonly status: string;
  readonly title: string;
};

export type AppFailure = {
  readonly code: string;
  readonly message: string;
};

export type LoadTabResult =
  | { readonly kind: 'ok'; readonly value: string }
  | { readonly kind: 'err'; readonly error: AppFailure };

export type RecordResult =
  | { readonly kind: 'ok'; readonly value: RecordItem }
  | { readonly kind: 'err'; readonly error: AppFailure };

export type DeliveryMode = 'ready' | 'cancellable' | 'uncancellable';
export type OutcomePlan = { readonly kind: 'ok' } | { readonly kind: 'err'; readonly error: AppFailure };

export interface PendingCall {
  readonly operation: 'load-tab' | 'load-record' | 'save-record';
  readonly key: string;
  readonly signal: AbortSignal;
  aborted: boolean;
  abortReason: unknown;
  delivered: boolean;
  release(): void;
}

interface QueuedPlan {
  readonly delivery: DeliveryMode;
  readonly outcome: OutcomePlan;
}

const records = new Map<string, RecordItem>();
const tabs = new Map<string, string>();
const tabPlans: QueuedPlan[] = [];
const loadPlans: QueuedPlan[] = [];
const savePlans: QueuedPlan[] = [];
const calls: PendingCall[] = [];

export function resetStore(): void {
  records.clear();
  records.set('rec-1', { id: 'rec-1', title: '[spec] Alpha', priority: 2, status: 'active' });
  records.set('rec-2', { id: 'rec-2', title: '[spec] Beta', priority: 1, status: 'draft' });
  records.set('rec-3', { id: 'rec-3', title: '[spec] Gamma', priority: 3, status: 'active' });
  tabs.clear();
  tabs.set('overview', 'Overview notes');
  tabs.set('activity', 'Activity feed');
  tabPlans.length = 0;
  loadPlans.length = 0;
  savePlans.length = 0;
  calls.length = 0;
}

resetStore();

export function planTab(delivery: DeliveryMode, outcome: OutcomePlan = { kind: 'ok' }): void {
  tabPlans.push({ delivery, outcome });
}
export function planLoad(delivery: DeliveryMode, outcome: OutcomePlan = { kind: 'ok' }): void {
  loadPlans.push({ delivery, outcome });
}
export function planSave(delivery: DeliveryMode, outcome: OutcomePlan = { kind: 'ok' }): void {
  savePlans.push({ delivery, outcome });
}
export function callsFor(operation: PendingCall['operation']): readonly PendingCall[] {
  return calls.filter((entry) => entry.operation === operation);
}
export function getStoredRecord(id: string): RecordItem | undefined {
  return records.get(id);
}

function schedule<T>(
  operation: PendingCall['operation'],
  key: string,
  queue: QueuedPlan[],
  signal: AbortSignal,
  resolveValue: (plan: QueuedPlan) => T
): T | Promise<T> {
  const plan = queue.shift();
  if (!plan) {
    throw new Error(\`Unexpected \${operation} call for \${key}\`);
  }
  let releaseFn: () => void = () => {};
  const call: PendingCall = {
    operation,
    key,
    signal,
    aborted: signal.aborted,
    abortReason: signal.aborted ? signal.reason : null,
    delivered: false,
    release() {
      releaseFn();
    },
  };
  calls.push(call);
  if (plan.delivery === 'ready') {
    call.delivered = true;
    return resolveValue(plan);
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      call.aborted = true;
      call.abortReason = signal.reason;
      if (plan.delivery === 'cancellable' && !settled) {
        settled = true;
        reject(signal.reason ?? new Error('aborted'));
      }
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    releaseFn = () => {
      if (settled) return;
      settled = true;
      call.delivered = true;
      resolve(resolveValue(plan));
    };
  });
}

export function loadTab(selected: string, signal: AbortSignal): LoadTabResult | Promise<LoadTabResult> {
  return schedule('load-tab', selected, tabPlans, signal, (plan) => {
    if (plan.outcome.kind === 'err') return { kind: 'err', error: plan.outcome.error };
    const text = tabs.get(selected);
    if (text === undefined) {
      return { kind: 'err', error: { code: 'not-found', message: 'Missing tab ' + selected } };
    }
    return { kind: 'ok', value: text };
  });
}

export function loadRecord(recordId: string, signal: AbortSignal): RecordResult | Promise<RecordResult> {
  return schedule('load-record', recordId, loadPlans, signal, (plan) => {
    if (plan.outcome.kind === 'err') return { kind: 'err', error: plan.outcome.error };
    const found = records.get(recordId);
    if (!found) {
      return { kind: 'err', error: { code: 'not-found', message: 'Missing record ' + recordId } };
    }
    return { kind: 'ok', value: found };
  });
}

export function saveRecord(
  recordId: string,
  title: string,
  priority: number,
  status: string,
  signal: AbortSignal
): RecordResult | Promise<RecordResult> {
  return schedule('save-record', recordId, savePlans, signal, (plan) => {
    if (plan.outcome.kind === 'err') return { kind: 'err', error: plan.outcome.error };
    const next: RecordItem = { id: recordId, title, priority, status };
    records.set(recordId, next);
    return { kind: 'ok', value: next };
  });
}
`;

const REACT_APP_CLIENT_TSX = `import React, { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
  RecordsWorkspace,
  type LoadRecordResult,
  type LoadTabResult,
  type RecordsWorkspaceHandle,
  type SaveRecordResult,
} from './generated/RecordsWorkspace';
import {
  RecordEditor,
  WORKSPACE_CTX,
  type RecordEditorHandle,
} from './generated/RecordEditor';
import {
  AsyncTabPanel,
  WORKSPACE_CTX as TAB_WORKSPACE_CTX,
  type AsyncTabPanelHandle,
} from './generated/AsyncTabPanel';
import * as store from './record-store';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
type _CheckLoadTab = Assert<Same<LoadTabResult, store.LoadTabResult>>;
type _CheckLoadRecord = Assert<Same<LoadRecordResult, store.RecordResult>>;
type _CheckSaveRecord = Assert<Same<SaveRecordResult, store.RecordResult>>;

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
}

export interface ReactTraceReport {
  mode: string;
  workspace: {
    initialRowIds: string;
    initialRowCount: number;
    staleTabLabel: string;
    reloadedTabLabel: string;
    afterAddRowIds: string;
    afterRemoveRowIds: string;
    cancelledLoadAborted: boolean;
    cancelledLoadReason: unknown;
    cancelledLoadDelivered: boolean;
    lateRec1Delivered: boolean;
    activeRec3Label: string;
  };
  editor: {
    initialMode: string;
    initialDraftTitle: string;
    invalidCode: string;
    invalidMessage: string;
    invalidDraftKept: string;
    saveCallsAfterValidationFail: number;
    conflictCode: string;
    conflictDraftKept: string;
    savedSummary: string;
    storedTitleAfterSave: string;
    explicitCancelReason: unknown;
    explicitCancelMode: string;
    retireCancelAborted: boolean;
    retireCancelReason: unknown;
    retireCancelDelivered: boolean;
  };
  ruleProbe: {
    probeCanSave: boolean;
    probeFeedbackKind: string;
    probeFeedbackCode: string;
    probeFeedbackMessage: string;
    probeSavedSummary: string;
    probeSaveCalls: number;
    lowPriorityCode: string;
    lowPriorityMessage: string;
    lowPrioritySaveCalls: number;
    validV2Summary: string;
    validV2SaveCalls: number;
  };
}

export async function runTrace(mode: 'v1' | 'v2'): Promise<ReactTraceReport> {
  store.resetStore();
  const host = document.createElement('main');
  document.body.append(host);
  const root = createRoot(host);

  // Part 1: Full Workspace (List/Detail/Edit + Context + Owned Async Tabs + leave cancel)
  const wsRef = createRef<RecordsWorkspaceHandle>();
  store.planTab('cancellable', { kind: 'ok' });
  await React.act(async () => {
    root.render(<RecordsWorkspace ref={wsRef} />);
  });
  await React.act(settle);

  const initialRowIds = wsRef.current!.rowIds;
  const initialRowCount = wsRef.current!.rowCount;

  // Switch activeTab while initial tab load is pending -> stale detection on resume.
  await React.act(async () => {
    wsRef.current!.selectTab('activity');
  });
  await React.act(async () => {
    store.callsFor('load-tab')[0]!.release();
    await settle();
  });
  const staleTabLabel = host.querySelectorAll('section')[0]?.textContent ?? '';

  // Reload standalone AsyncTabPanel with Context provider to confirm latest ready delivery.
  const tabRef = createRef<AsyncTabPanelHandle>();
  const tabHost = document.createElement('div');
  document.body.append(tabHost);
  const tabRoot = createRoot(tabHost);
  const tabProvider = TAB_WORKSPACE_CTX.createProvider({
    activeTab: 'activity',
    rowCount: 2,
    screen: 'list',
    selectedId: 'rec-1',
  });
  store.planTab('ready', { kind: 'ok' });
  await React.act(async () => {
    tabRoot.render(
      <TAB_WORKSPACE_CTX.Provider value={tabProvider}>
        <AsyncTabPanel ref={tabRef} />
      </TAB_WORKSPACE_CTX.Provider>
    );
  });
  await React.act(settle);
  const reloadedTabLabel = tabRef.current!.label;
  await React.act(async () => {
    tabRoot.unmount();
  });
  tabHost.remove();

  // Add & remove rows with stable identity.
  await React.act(async () => {
    wsRef.current!.addRow('rec-3', '[spec] Gamma');
  });
  const afterAddRowIds = wsRef.current!.rowIds;
  await React.act(async () => {
    wsRef.current!.removeRow('rec-2');
  });
  const afterRemoveRowIds = wsRef.current!.rowIds;

  // Open detail for rec-1 (cancellable), then leave before response -> owner-ended cancel.
  store.planLoad('cancellable', { kind: 'ok' });
  await React.act(async () => {
    wsRef.current!.openDetail('rec-1');
  });
  await React.act(settle);
  const loadReq1 = store.callsFor('load-record')[0]!;
  await React.act(async () => {
    wsRef.current!.backToList();
  });
  await React.act(settle);
  loadReq1.release();
  await React.act(settle);

  // Open rec-1 (uncancellable), switch to rec-3 (ready), then release late rec-1 -> isolated!
  store.planLoad('uncancellable', { kind: 'ok' });
  await React.act(async () => {
    wsRef.current!.openDetail('rec-1');
  });
  await React.act(settle);
  const lateRec1 = store.callsFor('load-record')[1]!;
  store.planLoad('ready', { kind: 'ok' });
  await React.act(async () => {
    wsRef.current!.openDetail('rec-3');
  });
  await React.act(settle);
  await React.act(async () => {
    lateRec1.release();
    await settle();
  });
  const activeRec3Label = host.querySelectorAll('section')[1]?.textContent ?? '';

  await React.act(async () => {
    root.unmount();
  });

  // Part 2: Standalone RecordEditor (validation, failure recovery, retry, cancel, retire)
  store.resetStore();
  const editorRef = createRef<RecordEditorHandle>();
  const editorProvider = WORKSPACE_CTX.createProvider({
    activeTab: 'overview',
    rowCount: 2,
    screen: 'detail',
    selectedId: 'rec-1',
  });
  const editorRoot = createRoot(host);
  store.planLoad('ready', { kind: 'ok' });
  await React.act(async () => {
    editorRoot.render(
      <WORKSPACE_CTX.Provider value={editorProvider}>
        <RecordEditor ref={editorRef} recordId="rec-1" />
      </WORKSPACE_CTX.Provider>
    );
  });
  await React.act(settle);

  const initialMode = editorRef.current!.mode;
  const initialDraftTitle = editorRef.current!.draftTitle;

  await React.act(async () => {
    editorRef.current!.beginEdit();
    editorRef.current!.updateDraft('Plain title', 2, 'active');
    editorRef.current!.submitSave();
  });
  await React.act(settle);
  const invalidFb = editorRef.current!.feedback;
  const invalidCode = invalidFb.kind === 'validation_error' ? invalidFb.code : '';
  const invalidMessage = invalidFb.kind === 'validation_error' ? invalidFb.message : '';
  const invalidDraftKept = editorRef.current!.draftTitle;
  const saveCallsAfterValidationFail = store.callsFor('save-record').length;

  let conflictCode = '';
  let conflictDraftKept = '';
  let savedSummary = '';
  let storedTitleAfterSave = '';
  let explicitCancelReason: unknown = null;
  let explicitCancelMode = '';
  let retireCancelAborted = false;
  let retireCancelReason: unknown = null;
  let retireCancelDelivered = false;

  if (mode === 'v1') {
    await React.act(async () => {
      editorRef.current!.updateDraft('[spec] Release plan', 2, 'active');
    });
    store.planSave('ready', {
      kind: 'err',
      error: { code: 'conflict', message: 'Version mismatch; retry save' },
    });
    await React.act(async () => {
      editorRef.current!.submitSave();
    });
    await React.act(settle);
    const conflictFb = editorRef.current!.feedback;
    conflictCode = conflictFb.kind === 'save_error' ? conflictFb.code : '';
    conflictDraftKept = editorRef.current!.draftTitle;

    // Retry with intact draft -> commits!
    store.planSave('ready', { kind: 'ok' });
    await React.act(async () => {
      editorRef.current!.submitSave();
    });
    await React.act(settle);
    const savedFb = editorRef.current!.feedback;
    savedSummary = savedFb.kind === 'saved' ? savedFb.summary : '';
    storedTitleAfterSave = store.getStoredRecord('rec-1')?.title ?? '';

    // Explicit cancel during pending save.
    store.planSave('cancellable', { kind: 'ok' });
    await React.act(async () => {
      editorRef.current!.submitSave();
    });
    await React.act(settle);
    const explicitSave = store.callsFor('save-record')[2]!;
    await React.act(async () => {
      editorRef.current!.cancelPending();
    });
    await React.act(settle);
    explicitCancelReason = explicitSave.abortReason;
    explicitCancelMode = editorRef.current!.mode;

    // Unmount during pending save -> owner-ended cancellation.
    store.planSave('cancellable', { kind: 'ok' });
    await React.act(async () => {
      editorRef.current!.submitSave();
    });
    await React.act(settle);
    const retiringSave = store.callsFor('save-record')[3]!;
    await React.act(async () => {
      editorRoot.unmount();
    });
    await React.act(settle);
    retiringSave.release();
    await React.act(settle);
    retireCancelAborted = retiringSave.aborted;
    retireCancelReason = retiringSave.abortReason;
    retireCancelDelivered = retiringSave.delivered;
  } else {
    await React.act(async () => {
      editorRoot.unmount();
    });
  }

  // Part 3: Cross-target shared-rule probe (exact same draft tested in v1 vs v2).
  store.resetStore();
  const probeRef = createRef<RecordEditorHandle>();
  const probeRoot = createRoot(host);
  store.planLoad('ready', { kind: 'ok' });
  await React.act(async () => {
    probeRoot.render(
      <WORKSPACE_CTX.Provider value={editorProvider}>
        <RecordEditor ref={probeRef} recordId="rec-1" />
      </WORKSPACE_CTX.Provider>
    );
  });
  await React.act(settle);

  await React.act(async () => {
    probeRef.current!.updateDraft('[spec] Release plan', 2, 'active');
  });
  const probeCanSave = probeRef.current!.canSave;
  if (mode === 'v1') {
    store.planSave('ready', { kind: 'ok' });
  }
  await React.act(async () => {
    probeRef.current!.submitSave();
  });
  await React.act(settle);
  const probeFb = probeRef.current!.feedback;
  const probeSaveCalls = store.callsFor('save-record').length;

  let lowPriorityCode = '';
  let lowPriorityMessage = '';
  let lowPrioritySaveCalls = probeSaveCalls;
  let validV2Summary = '';
  let validV2SaveCalls = probeSaveCalls;

  if (mode === 'v2') {
    await React.act(async () => {
      probeRef.current!.updateDraft('[ship] Release plan', 2, 'active');
      probeRef.current!.submitSave();
    });
    await React.act(settle);
    const lowFb = probeRef.current!.feedback;
    lowPriorityCode = lowFb.kind === 'validation_error' ? lowFb.code : '';
    lowPriorityMessage = lowFb.kind === 'validation_error' ? lowFb.message : '';
    lowPrioritySaveCalls = store.callsFor('save-record').length;

    await React.act(async () => {
      probeRef.current!.updateDraft('[ship] Release plan', 4, 'active');
    });
    store.planSave('ready', { kind: 'ok' });
    await React.act(async () => {
      probeRef.current!.submitSave();
    });
    await React.act(settle);
    const v2Fb = probeRef.current!.feedback;
    validV2Summary = v2Fb.kind === 'saved' ? v2Fb.summary : '';
    validV2SaveCalls = store.callsFor('save-record').length;
  }

  await React.act(async () => {
    probeRoot.unmount();
  });
  host.remove();

  return {
    mode,
    workspace: {
      initialRowIds,
      initialRowCount,
      staleTabLabel,
      reloadedTabLabel,
      afterAddRowIds,
      afterRemoveRowIds,
      cancelledLoadAborted: loadReq1.aborted,
      cancelledLoadReason: loadReq1.abortReason,
      cancelledLoadDelivered: loadReq1.delivered,
      lateRec1Delivered: lateRec1.delivered,
      activeRec3Label,
    },
    editor: {
      initialMode,
      initialDraftTitle,
      invalidCode,
      invalidMessage,
      invalidDraftKept,
      saveCallsAfterValidationFail,
      conflictCode,
      conflictDraftKept,
      savedSummary,
      storedTitleAfterSave,
      explicitCancelReason,
      explicitCancelMode,
      retireCancelAborted,
      retireCancelReason,
      retireCancelDelivered,
    },
    ruleProbe: {
      probeCanSave,
      probeFeedbackKind: probeFb.kind,
      probeFeedbackCode: probeFb.kind === 'validation_error' ? probeFb.code : '',
      probeFeedbackMessage: probeFb.kind === 'validation_error' ? probeFb.message : '',
      probeSavedSummary: probeFb.kind === 'saved' ? probeFb.summary : '',
      probeSaveCalls,
      lowPriorityCode,
      lowPriorityMessage,
      lowPrioritySaveCalls,
      validV2Summary,
      validV2SaveCalls,
    },
  };
}
`;

const REACT_HOST_BUILD_SCRIPT = `import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const entry = path.join(root, 'src/app-client.tsx');
const options = {
  target: ts.ScriptTarget.ES2022,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  types: [],
  allowImportingTsExtensions: true,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
};
const program = ts.createProgram([entry], options);
const diagnostics = ts.getPreEmitDiagnostics(program);
assert.equal(
  diagnostics.length,
  0,
  ts.formatDiagnostics(diagnostics, {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: () => root,
    getNewLine: () => '\\n',
  })
);
console.log('react-host-build: tsc --noEmit ok');
`;

const REACT_HOST_PACKAGE_SCRIPT = `import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { build } from 'esbuild';

mkdirSync('dist', { recursive: true });
await build({
  entryPoints: ['src/app-client.tsx'],
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
  outfile: 'dist/records-app.prod.mjs',
});
const bytes = readFileSync('dist/records-app.prod.mjs');
const manifest = {
  artifact: 'dist/records-app.prod.mjs',
  minifiedBytes: bytes.byteLength,
  gzipBytes: gzipSync(bytes, { level: 9 }).byteLength,
  brotliBytes: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).byteLength,
  sha256: createHash('sha256').update(bytes).digest('hex'),
};
writeFileSync('dist/package-manifest.json', JSON.stringify(manifest, null, 2) + '\\n', 'utf8');
console.log('react-host-package:', JSON.stringify(manifest));
`;

const REACT_HOST_RUN_SCRIPT = `import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { build } from 'esbuild';
import { Window } from 'happy-dom';

const mode = readFileSync('trace-mode.txt', 'utf8').trim();
mkdirSync('dist', { recursive: true });
const outFile = path.resolve('dist/records-app.runner.mjs');
await build({
  entryPoints: ['src/app-client.tsx'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
  outfile: outFile,
});

const win = new Window({ url: 'http://localhost/' });
const globals = [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'Node',
  'Text',
  'Event',
  'EventTarget',
  'MutationObserver',
  'navigator',
];
for (const name of globals) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value: name === 'window' ? win : win[name],
  });
}
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  writable: true,
  value: true,
});

try {
  const mod = await import(pathToFileURL(outFile).href + '?v=' + Date.now());
  const report = await mod.runTrace(mode);
  writeFileSync('dist/run-trace.json', JSON.stringify(report, null, 2) + '\\n', 'utf8');
  console.log('react-host-run: ok (' + mode + ')');
} finally {
  await win.happyDOM.close();
}
`;

// ---------------------------------------------------------------------------
// Test 1: Existing Context/owned-async Tabs through @proto.ui/app build/check/run/package

test('existing Context/owned-async Tabs compiles, audits, runs, and packages for both React and GPUI via @proto.ui/app', async (t) => {
  const root = createWorkspace(t, 'pui-c45-tabs-', { withReactDeps: true });
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'src/tabs.proto.ts'), tabsExample, 'utf8');
  writeFileSync(
    path.join(root, 'host-stage.mjs'),
    `import { appendFileSync, existsSync } from 'node:fs';
const stage = process.argv[2];
if (!existsSync('src/generated/AsyncTabsOwner.ts') || !existsSync('src/generated/AsyncTabsOwnerGpui.rs')) {
  process.exit(2);
}
appendFileSync('stages.log', stage + '\\n');
`,
    'utf8'
  );
  const stageCmd = (stage) => [process.execPath, 'host-stage.mjs', stage].map(shellWord).join(' ');
  writeManifest(root, {
    target: 'react',
    minimumReact: '19.2',
    components: [
      { source: 'src/tabs.proto.ts', export: 'default', name: 'AsyncTabsOwner', target: 'react' },
      {
        source: 'src/tabs.proto.ts',
        export: 'AsyncTabPanel',
        name: 'AsyncTabPanel',
        target: 'react',
      },
      {
        source: 'src/tabs.proto.ts',
        export: 'default',
        name: 'AsyncTabsOwnerGpui',
        target: 'gpui',
      },
    ],
    bindings: {
      react: { 'authoring.load-tab': { module: '../tabs-loader', export: 'loadTab' } },
      gpui: { 'authoring.load-tab': { path: 'crate::tabs_loader::load_owner_tab' } },
    },
    host: {
      build: stageCmd('build'),
      run: stageCmd('run'),
      package: stageCmd('package'),
    },
  });

  const built = await runPui(root, 'build');
  assert.equal(built.status, 0, built.stderr);

  const audited = await runPui(root, 'check', '--audit', '--json');
  assert.equal(audited.status, 0, audited.stderr);
  const report = JSON.parse(audited.stdout);
  assert.equal(report.ok, true);
  // Each target has one module for the Context key that its units share.
  assert.equal(report.units.length, 5);
  assert.deepEqual(sharedOutputs(report.units), [
    'TAB_SELECTION-7090ed27.ts',
    'TAB_SELECTION_4aa265da.rs',
  ]);
  const reactOwner = report.units.find((u) => u.name === 'AsyncTabsOwner');
  const gpuiOwner = report.units.find((u) => u.name === 'AsyncTabsOwnerGpui');
  assert.ok(reactOwner.audit.minifiedBundleBytes > 0);
  assert.ok(reactOwner.audit.boundExterns['authoring.load-tab']);
  assert.equal(gpuiOwner.status, 'fresh');
  assert.ok(gpuiOwner.audit.generatedBytes > 0);

  const runRes = await runPui(root, 'run');
  assert.equal(runRes.status, 0, runRes.stderr);
  const pkgRes = await runPui(root, 'package');
  assert.equal(pkgRes.status, 0, pkgRes.stderr);
  const stages = readFileSync(path.join(root, 'stages.log'), 'utf8').trim().split('\n');
  assert.deepEqual(stages, ['build', 'build', 'run', 'build', 'package']);
});

// ---------------------------------------------------------------------------
// Test 2: Incremental build + watch closure invalidation + pui watch CLI + compile-cli

test('incremental build, watch closure invalidation on rules.ts edit, zero leaked handles, and proto-compiler CLI', async (t) => {
  const root = createWorkspace(t, 'pui-c45-watch-');
  materializeC45AppSources(root, { rules: C45_RULES_V1 });
  writeFileSync(path.join(root, 'src/badge.proto.ts'), badgeExample, 'utf8');
  writeManifest(root, {
    target: 'react',
    minimumReact: '19.2',
    components: [
      { source: 'src/app.proto.ts', export: 'default', name: 'RecordsWorkspace', target: 'react' },
      { source: 'src/app.proto.ts', export: 'RecordEditor', name: 'RecordEditor', target: 'react' },
      {
        source: 'src/app.proto.ts',
        export: 'default',
        name: 'RecordsWorkspaceGpui',
        target: 'gpui',
      },
      {
        source: 'src/app.proto.ts',
        export: 'RecordEditor',
        name: 'RecordEditorGpui',
        target: 'gpui',
      },
      { source: 'src/badge.proto.ts', export: 'default', name: 'StatusBadge', target: 'react' },
    ],
    bindings: {
      react: {
        'app.load-tab': { module: '../record-store', export: 'loadTab' },
        'app.load-record': { module: '../record-store', export: 'loadRecord' },
        'app.save-record': { module: '../record-store', export: 'saveRecord' },
      },
      gpui: {
        'app.load-tab': { path: 'crate::record_store::load_workspace_tab' },
        'app.load-record': { path: 'crate::record_store::load_workspace_record' },
        'app.save-record': { path: 'crate::record_store::save_workspace_record' },
      },
    },
    host: {
      dev: `${shellWord(process.execPath)} -e "process.exit(99)"`,
    },
  });

  // 1. Cold build writes all 5 units and the Context module that each target's two app units
  //    import; second build skips them all (unchanged bytes & mtimes).
  const project = await loadProject(root);
  const first = await appBuild(project);
  assert.equal(first.ok, true, JSON.stringify(first.units));
  assert.deepEqual(
    first.units.map((u) => u.status),
    Array(7).fill('written')
  );
  assert.deepEqual(sharedOutputs(first.units), [
    'WORKSPACE_CTX-6e423f33.ts',
    `${WORKSPACE_CTX_MODULE}.rs`,
  ]);
  const outFiles = [
    'RecordsWorkspace.ts',
    'RecordEditor.ts',
    'RecordsWorkspaceGpui.rs',
    'RecordEditorGpui.rs',
    'StatusBadge.ts',
  ];
  const mtimesBefore = outFiles.map(
    (f) => statSync(path.join(root, 'src/generated', f), { bigint: true }).mtimeNs
  );
  const second = await appBuild(await loadProject(root));
  assert.deepEqual(
    second.units.map((u) => u.status),
    Array(7).fill('unchanged')
  );
  assert.deepEqual(
    outFiles.map((f) => statSync(path.join(root, 'src/generated', f), { bigint: true }).mtimeNs),
    mtimesBefore
  );

  // 2. Real fs.watch incremental rebuild: mutating ONLY src/rules.ts rebuilds ONLY the 4
  //    app.proto.ts units (both React & GPUI) and NEVER touches unrelated StatusBadge.
  const events = createInbox();
  const watcher = await appWatch(await loadProject(root), { onEvent: (ev) => events.push(ev) });
  t.after(() => watcher.close());
  await events.next((ev) => ev.type === 'ready');
  const countBeforeEdit = events.items.length;

  writeFileSync(path.join(root, 'src/rules.ts'), C45_RULES_V2, 'utf8');
  const rebuiltUnits = [];
  for (let i = 0; i < 6; i++) {
    const ev = await events.next((e) => e.type === 'built' || e.type === 'failed');
    assert.equal(ev.type, 'built', JSON.stringify(ev));
    // The rules do not reach the shared Context modules.
    if (ev.unit.shared) assert.equal(ev.unit.status, 'unchanged');
    else {
      assert.equal(ev.unit.status, 'written');
      rebuiltUnits.push(path.basename(ev.unit.output));
    }
  }
  assert.deepEqual(
    rebuiltUnits.sort(),
    ['RecordEditor.ts', 'RecordEditorGpui.rs', 'RecordsWorkspace.ts', 'RecordsWorkspaceGpui.rs'],
    'mutating rules.ts must rebuild both React and GPUI app units and skip unrelated StatusBadge'
  );
  assert.equal(
    events.items.slice(countBeforeEdit).some((ev) => ev.unit?.output?.endsWith('StatusBadge.ts')),
    false
  );
  // Both React and GPUI outputs now carry the mutated shared rule from rules.ts v2.
  assert.ok(
    readFileSync(path.join(root, 'src/generated/RecordEditor.ts'), 'utf8').includes('[ship]')
  );
  assert.ok(
    readFileSync(path.join(root, 'src/generated/RecordEditorGpui.rs'), 'utf8').includes('[ship]')
  );

  await watcher.close();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(
    process.getActiveResourcesInfo().includes('FSEventWrap'),
    false,
    'watcher.close() must leave zero leaked FSEventWrap handles'
  );

  // 3. pui watch CLI runs cleanly without launching host.dev and exits 0 on SIGINT.
  const watchChild = spawn(process.execPath, [appCli, 'watch', '--root', root], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    if (watchChild.exitCode === null && watchChild.signalCode === null) {
      watchChild.kill('SIGKILL');
    }
  });
  let watchOut = '';
  let watchErr = '';
  const watchReady = new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`pui watch timed out:\n${watchOut}\n${watchErr}`)),
      20_000
    );
    watchChild.stdout.on('data', (chunk) => {
      watchOut += String(chunk);
      if (watchOut.includes('ready  watching ')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    watchChild.stderr.on('data', (chunk) => {
      watchErr += String(chunk);
    });
  });
  const watchEnded = new Promise((resolve) =>
    watchChild.once('close', (status, signal) => resolve({ status, signal }))
  );
  await watchReady;
  watchChild.kill('SIGINT');
  const watchExit = await watchEnded;
  assert.equal(watchExit.status, 0, `pui watch stdout=${watchOut}\nstderr=${watchErr}`);
  assert.doesNotMatch(watchOut, /^host /m);

  // 4. Direct proto-compiler compile CLI emits both React (with sourcemap) and GPUI from same source.
  const cliOutDir = path.join(root, 'cli-out');
  mkdirSync(cliOutDir, { recursive: true });
  const bindingsFile = path.join(root, 'cli-bindings.json');
  writeJson(bindingsFile, {
    react: {
      'app.load-record': { module: '../record-store', export: 'loadRecord' },
      'app.save-record': { module: '../record-store', export: 'saveRecord' },
    },
    gpui: {
      'app.load-record': { path: 'crate::record_store::load_editor_record' },
      'app.save-record': { path: 'crate::record_store::save_editor_record' },
    },
  });
  const reactCli = spawnSync(
    process.execPath,
    [
      compilerCli,
      'compile',
      'src/app.proto.ts',
      '--target',
      'react',
      '--export',
      'RecordEditor',
      '--name',
      'RecordEditor',
      '--bindings',
      bindingsFile,
      '--out',
      'cli-out/RecordEditor.ts',
      '--sourcemap',
      '--json',
    ],
    { cwd: root, encoding: 'utf8' }
  );
  assert.equal(reactCli.status, 0, reactCli.stderr);
  const reactCliJson = JSON.parse(reactCli.stdout);
  assert.equal(reactCliJson.status, 'ok');
  assert.ok(existsSync(path.join(cliOutDir, 'RecordEditor.ts.map')));

  const gpuiCli = spawnSync(
    process.execPath,
    [
      compilerCli,
      'compile',
      'src/app.proto.ts',
      '--target',
      'gpui',
      '--export',
      'RecordEditor',
      '--name',
      'RecordEditor',
      '--bindings',
      bindingsFile,
      '--out',
      'cli-out/RecordEditor.rs',
      '--json',
    ],
    { cwd: root, encoding: 'utf8' }
  );
  assert.equal(gpuiCli.status, 0, gpuiCli.stderr);
  assert.equal(JSON.parse(gpuiCli.stdout).status, 'ok');
  assert.ok(readFileSync(path.join(cliOutDir, 'RecordEditor.rs'), 'utf8').includes('[ship]'));

  // Negative control: unbound extern fails closed with exit code 2.
  const unboundCli = spawnSync(
    process.execPath,
    [
      compilerCli,
      'compile',
      'src/app.proto.ts',
      '--target',
      'gpui',
      '--export',
      'RecordEditor',
      '--name',
      'RecordEditor',
      '--json',
    ],
    { cwd: root, encoding: 'utf8' }
  );
  assert.equal(unboundCli.status, 2);
  assert.equal(JSON.parse(unboundCli.stderr).diagnostics[0].code, 'extern-unbound');
});

// ---------------------------------------------------------------------------
// Test 3: Real React App Build (tsc), Run (live React 19 + happy-dom), Package (esbuild),
//         and Shared-Rule Edit Propagation (rules.ts v1 -> v2)

test('React real application builds (strict tsc), packages (esbuild), executes full List/Detail/Edit + Tabs trace, and propagates shared rules.ts edits', async (t) => {
  const root = createWorkspace(t, 'pui-c45-react-app-', { withReactDeps: true });
  materializeC45AppSources(root, { rules: C45_RULES_V1 });
  writeFileSync(path.join(root, 'src/record-store.ts'), REACT_RECORD_STORE_TS, 'utf8');
  writeFileSync(path.join(root, 'src/app-client.tsx'), REACT_APP_CLIENT_TSX, 'utf8');
  writeFileSync(path.join(root, 'host-build.mjs'), REACT_HOST_BUILD_SCRIPT, 'utf8');
  writeFileSync(path.join(root, 'host-package.mjs'), REACT_HOST_PACKAGE_SCRIPT, 'utf8');
  writeFileSync(path.join(root, 'host-run.mjs'), REACT_HOST_RUN_SCRIPT, 'utf8');
  writeFileSync(path.join(root, 'trace-mode.txt'), 'v1\n', 'utf8');

  writeManifest(root, {
    target: 'react',
    minimumReact: '19.2',
    components: [
      { source: 'src/app.proto.ts', export: 'default', name: 'RecordsWorkspace' },
      { source: 'src/app.proto.ts', export: 'RecordEditor', name: 'RecordEditor' },
      { source: 'src/app.proto.ts', export: 'AsyncTabPanel', name: 'AsyncTabPanel' },
    ],
    bindings: {
      react: {
        'app.load-tab': { module: '../record-store', export: 'loadTab' },
        'app.load-record': { module: '../record-store', export: 'loadRecord' },
        'app.save-record': { module: '../record-store', export: 'saveRecord' },
      },
    },
    host: {
      build: [process.execPath, 'host-build.mjs'].map(shellWord).join(' '),
      run: [process.execPath, 'host-run.mjs'].map(shellWord).join(' '),
      package: [process.execPath, 'host-package.mjs'].map(shellWord).join(' '),
    },
  });

  // 1. Build + Package + Run under rules.ts v1.
  const pkgV1 = await runPui(root, 'package');
  assert.equal(pkgV1.status, 0, `pui package v1 failed:\n${pkgV1.stdout}\n${pkgV1.stderr}`);
  const manifestV1 = JSON.parse(
    readFileSync(path.join(root, 'dist/package-manifest.json'), 'utf8')
  );
  assert.ok(manifestV1.minifiedBytes > 0, JSON.stringify(manifestV1));
  assert.ok(manifestV1.gzipBytes > 0 && manifestV1.brotliBytes > 0);
  t.diagnostic(
    `React C45 package v1: ${manifestV1.minifiedBytes} B min / ${manifestV1.gzipBytes} B gzip / ${manifestV1.brotliBytes} B brotli`
  );

  const runV1 = await runPui(root, 'run');
  assert.equal(runV1.status, 0, `pui run v1 failed:\n${runV1.stdout}\n${runV1.stderr}`);
  const traceV1 = JSON.parse(readFileSync(path.join(root, 'dist/run-trace.json'), 'utf8'));

  // Assert full independent expected trace for v1 (matching GPUI's list_detail_edit trace).
  assert.equal(traceV1.workspace.initialRowIds, C45_EXPECTED.initialRows);
  assert.equal(traceV1.workspace.initialRowCount, 2);
  assert.equal(traceV1.workspace.staleTabLabel, 'Tab:Stale:overview>activity');
  assert.equal(traceV1.workspace.reloadedTabLabel, 'Tab:activity:Activity feed');
  assert.equal(traceV1.workspace.afterAddRowIds, C45_EXPECTED.afterAddRows);
  assert.equal(traceV1.workspace.afterRemoveRowIds, C45_EXPECTED.afterRemoveRows);
  assert.equal(traceV1.workspace.cancelledLoadAborted, true);
  assert.deepEqual(traceV1.workspace.cancelledLoadReason, { status: 'owner-ended' });
  assert.equal(traceV1.workspace.cancelledLoadDelivered, false);
  assert.equal(traceV1.workspace.lateRec1Delivered, true);
  assert.equal(traceV1.workspace.activeRec3Label, 'Editor:detail:rec-3:[spec] Gamma[P3/active]');

  assert.equal(traceV1.editor.initialMode, 'detail');
  assert.equal(traceV1.editor.initialDraftTitle, C45_EXPECTED.initialRecord.title);
  assert.equal(traceV1.editor.invalidCode, C45_EXPECTED.invalidNoTagDraft.expectedCode);
  assert.equal(traceV1.editor.invalidMessage, C45_EXPECTED.invalidNoTagDraft.expectedMessageV1);
  assert.equal(traceV1.editor.invalidDraftKept, C45_EXPECTED.invalidNoTagDraft.title);
  assert.equal(traceV1.editor.saveCallsAfterValidationFail, 0);
  assert.equal(traceV1.editor.conflictCode, C45_EXPECTED.conflictFailure.code);
  assert.equal(traceV1.editor.conflictDraftKept, C45_EXPECTED.crossRuleProbeDraft.title);
  assert.equal(traceV1.editor.savedSummary, C45_EXPECTED.crossRuleProbeDraft.v1SavedSummary);
  assert.equal(traceV1.editor.storedTitleAfterSave, C45_EXPECTED.crossRuleProbeDraft.title);
  assert.deepEqual(traceV1.editor.explicitCancelReason, { status: 'cancelled' });
  assert.equal(traceV1.editor.explicitCancelMode, 'cancelled');
  assert.equal(traceV1.editor.retireCancelAborted, true);
  assert.deepEqual(traceV1.editor.retireCancelReason, { status: 'owner-ended' });
  assert.equal(traceV1.editor.retireCancelDelivered, false);

  assert.equal(traceV1.ruleProbe.probeCanSave, true);
  assert.equal(traceV1.ruleProbe.probeFeedbackKind, 'saved');
  assert.equal(
    traceV1.ruleProbe.probeSavedSummary,
    C45_EXPECTED.crossRuleProbeDraft.v1SavedSummary
  );
  assert.equal(traceV1.ruleProbe.probeSaveCalls, 1);

  // 2. Mutate ONLY src/rules.ts (v1 -> v2), leaving src/app.proto.ts untouched!
  const appBefore = readFileSync(path.join(root, 'src/app.proto.ts'), 'utf8');
  writeFileSync(path.join(root, 'src/rules.ts'), C45_RULES_V2, 'utf8');
  writeFileSync(path.join(root, 'trace-mode.txt'), 'v2\n', 'utf8');
  assert.equal(readFileSync(path.join(root, 'src/app.proto.ts'), 'utf8'), appBefore);

  const pkgV2 = await runPui(root, 'package');
  assert.equal(pkgV2.status, 0, `pui package v2 failed:\n${pkgV2.stdout}\n${pkgV2.stderr}`);
  const manifestV2 = JSON.parse(
    readFileSync(path.join(root, 'dist/package-manifest.json'), 'utf8')
  );
  assert.notEqual(
    manifestV2.sha256,
    manifestV1.sha256,
    'repackaging after shared rules.ts edit must produce an updated production bundle'
  );

  const runV2 = await runPui(root, 'run');
  assert.equal(runV2.status, 0, `pui run v2 failed:\n${runV2.stdout}\n${runV2.stderr}`);
  const traceV2 = JSON.parse(readFileSync(path.join(root, 'dist/run-trace.json'), 'utf8'));

  // Exact same probe draft that v1 accepted is now rejected by rules.ts v2!
  assert.equal(traceV2.ruleProbe.probeCanSave, false);
  assert.equal(traceV2.ruleProbe.probeFeedbackKind, 'validation_error');
  assert.equal(
    traceV2.ruleProbe.probeFeedbackCode,
    C45_EXPECTED.crossRuleProbeDraft.v2ExpectedCode
  );
  assert.equal(
    traceV2.ruleProbe.probeFeedbackMessage,
    C45_EXPECTED.crossRuleProbeDraft.v2ExpectedMessage
  );
  assert.equal(traceV2.ruleProbe.probeSaveCalls, 0);
  assert.equal(traceV2.ruleProbe.lowPriorityCode, C45_EXPECTED.v2LowPriorityDraft.expectedCode);
  assert.equal(
    traceV2.ruleProbe.lowPriorityMessage,
    C45_EXPECTED.v2LowPriorityDraft.expectedMessage
  );
  assert.equal(traceV2.ruleProbe.lowPrioritySaveCalls, 0);
  assert.equal(traceV2.ruleProbe.validV2Summary, C45_EXPECTED.v2ValidDraft.expectedSummary);
  assert.equal(traceV2.ruleProbe.validV2SaveCalls, 1);
});

// ---------------------------------------------------------------------------
// Test 4: GPUI App Toolchain (pui build / check / rules.ts v1 -> v2 propagation, plus
//         full real Cargo pui build / run / package when PROTO_UI_REQUIRE_RUST_TOOLS=1)

test('GPUI application compiles via @proto.ui/app, propagates shared rules.ts edits, and executes/packages with Cargo when Rust toolchain is enforced', async (t) => {
  const root = createWorkspace(t, 'pui-c45-gpui-app-');
  materializeC45AppSources(root, { rules: C45_RULES_V1 });

  // 1. Unbound extern fails closed with exit code 2.
  writeManifest(root, {
    target: 'gpui',
    outDir: 'src/generated',
    components: [{ source: 'src/app.proto.ts', export: 'RecordEditor', name: 'RecordEditor' }],
  });
  const unbound = await runPui(root, 'build');
  assert.equal(unbound.status, 2, unbound.stderr);
  assert.match(unbound.stderr, /extern-unbound/);

  // 2. Bind GPUI externs and build rules.ts v1 -> check fresh -> mutate rules.ts -> rebuild v2.
  const gpuiConfig = (host = {}) => ({
    target: 'gpui',
    outDir: 'src/generated',
    components: [
      { source: 'src/app.proto.ts', export: 'default', name: 'RecordsWorkspace' },
      { source: 'src/app.proto.ts', export: 'RecordEditor', name: 'RecordEditor' },
    ],
    bindings: {
      gpui: {
        'app.load-tab': { path: 'crate::store::load_tab' },
        'app.load-record': { path: 'crate::store::load_record' },
        'app.save-record': { path: 'crate::store::save_record' },
      },
    },
    host,
  });
  writeManifest(root, gpuiConfig());
  const builtV1 = await runPui(root, 'build');
  assert.equal(builtV1.status, 0, builtV1.stderr);
  const checkedV1 = await appCheck(await loadProject(root));
  assert.equal(checkedV1.ok, true);
  assert.deepEqual(
    checkedV1.units.map((u) => [path.basename(u.output), u.status]),
    ['RecordEditor.rs', 'RecordsWorkspace.rs', `${WORKSPACE_CTX_MODULE}.rs`].map((file) => [
      file,
      'fresh',
    ])
  );

  const editorRsV1 = readFileSync(path.join(root, 'src/generated/RecordEditor.rs'), 'utf8');
  assert.ok(editorRsV1.includes('"[spec]"'), 'v1 GPUI RecordEditor must contain [spec] rule');
  assert.ok(
    editorRsV1.includes('Title must contain '),
    'v1 GPUI RecordEditor must emit validation message'
  );

  const rustfmt = isRustToolsRequired()
    ? resolveRustTools(t, ['rustfmt', 'cargo'], 'C45 GPUI app build/run/package')?.rustfmt
    : findRustTool('rustfmt').bin;
  if (rustfmt) {
    const fmt = spawnSync(
      rustfmt,
      ['--edition', '2021', '--check', path.join(root, 'src/generated/RecordEditor.rs')],
      {
        encoding: 'utf8',
      }
    );
    assert.equal(fmt.status, 0, `rustfmt --check failed:\n${fmt.stderr}`);
  }

  // Mutate ONLY src/rules.ts to v2 and rebuild via pui build.
  writeFileSync(path.join(root, 'src/rules.ts'), C45_RULES_V2, 'utf8');
  const builtV2 = await runPui(root, 'build');
  assert.equal(builtV2.status, 0, builtV2.stderr);
  const editorRsV2 = readFileSync(path.join(root, 'src/generated/RecordEditor.rs'), 'utf8');
  assert.ok(
    editorRsV2.includes('"[ship]"'),
    'v2 GPUI RecordEditor must contain mutated [ship] rule'
  );
  assert.notEqual(
    createHash('sha256').update(editorRsV1).digest('hex'),
    createHash('sha256').update(editorRsV2).digest('hex')
  );

  // 3. When PROTO_UI_REQUIRE_RUST_TOOLS=1 (compiler-04-consumers lane with cached CARGO_TARGET_DIR,
  //    test-governance), drive a REAL standalone GPUI Cargo app workspace through pui build / pui run /
  //    pui package for BOTH rules.ts v1 and rules.ts v2. Without enforcement, mark Test 4 skipped
  //    explicitly so this unenforced run is never reported as full native verification evidence.
  if (!isRustToolsRequired()) {
    const diagnostic =
      'C45 GPUI Cargo app build/run/package requires PROTO_UI_REQUIRE_RUST_TOOLS=1. ' +
      'Skipping native Cargo execution; this skip is not verification evidence ' +
      '(set PROTO_UI_REQUIRE_RUST_TOOLS=1 to fail closed).';
    t.diagnostic(diagnostic);
    t.skip(diagnostic);
    return;
  }
  resolveRustTools(t, ['rustfmt', 'cargo'], 'C45 GPUI app build/run/package');

  const pkgName = `proto-c45-gpui-app-${randomUUID()}`;
  writeFileSync(
    path.join(root, 'Cargo.toml'),
    `[package]
name = "${pkgName}"
version = "0.1.0"
edition = "2021"
publish = false

[lib]
name = "c45_gpui_app"

[workspace]
resolver = "2"

[workspace.dependencies]
gpui = { git = "${GPUI_SDK_REPO}", rev = "${GPUI_SDK_REV}", default-features = false }

[dependencies]
gpui.workspace = true
proto-ui-gpui-support = { path = ${JSON.stringify(gpuiSupportPath)} }

[dev-dependencies]
gpui = { workspace = true, features = ["test-support"] }
`,
    'utf8'
  );
  if (existsSync(gpuiSeedLock)) {
    writeFileSync(path.join(root, 'Cargo.lock'), readFileSync(gpuiSeedLock, 'utf8'), 'utf8');
  }
  writeFileSync(
    path.join(root, 'src/lib.rs'),
    `#[path = "generated/RecordEditor.rs"]
pub mod record_editor;
pub mod store;
#[allow(non_snake_case)]
#[path = "generated/${WORKSPACE_CTX_MODULE}.rs"]
mod ${WORKSPACE_CTX_MODULE};
`,
    'utf8'
  );
  writeFileSync(
    path.join(root, 'src/store.rs'),
    `use crate::record_editor;
use gpui::{AsyncApp, Global, Task};
use proto_ui_gpui_support::owned_tasks::TaskOperation;
use std::{cell::Cell, rc::Rc};

#[derive(Clone, Default)]
pub struct AppStore(pub Rc<Cell<usize>>);
impl Global for AppStore {}

pub fn load_record(id: String, _cx: &mut AsyncApp) -> TaskOperation<record_editor::LoadRecordResult> {
    TaskOperation::cancellable(Task::ready(record_editor::LoadRecordResult::ok(
        record_editor::LoadRecordResultOkValue {
            id,
            priority: 2.,
            status: "active".to_owned(),
            title: "[spec] Alpha".to_owned(),
        },
    )))
}

pub fn save_record(
    id: String,
    title: String,
    priority: f64,
    status: String,
    cx: &mut AsyncApp,
) -> TaskOperation<record_editor::SaveRecordResult> {
    cx.read_global::<AppStore, _>(|store, _| store.0.set(store.0.get() + 1));
    TaskOperation::cancellable(Task::ready(record_editor::SaveRecordResult::ok(
        record_editor::SaveRecordResultOkValue { id, priority, status, title },
    )))
}
`,
    'utf8'
  );
  mkdirSync(path.join(root, 'tests'), { recursive: true });
  writeFileSync(
    path.join(root, 'tests/app_rule_trace.rs'),
    `use c45_gpui_app::{record_editor, store::AppStore};
use gpui::{AppContext, NoopTextSystem, TestAppContext, TestDispatcher};
use proto_ui_gpui_support::ActionOutcome;
use std::{fs, sync::Arc};

#[test]
fn executes_generated_gpui_app_against_active_shared_rule() {
    let mode = fs::read_to_string("rule-mode.txt").unwrap();
    let mode = mode.trim();
    let mut cx = TestAppContext::build_with_text_system(
        TestDispatcher::new(0),
        None,
        Arc::new(NoopTextSystem),
    );
    let store = AppStore::default();
    cx.update(|app| app.set_global(store.clone()));
    let channel = cx.new(|_| {
        record_editor::WORKSPACE_CTX.provider(record_editor::WorkspaceCtxValue {
            activeTab: "overview".to_owned(),
            rowCount: 2.,
            screen: "detail".to_owned(),
            selectedId: "rec-1".to_owned(),
        })
    });
    let scope = record_editor::ContextScope::default().with(record_editor::WORKSPACE_CTX, channel);
    let editor = cx
        .update(|app| {
            record_editor::RecordEditor::mount(
                record_editor::RecordEditorProps { recordId: "rec-1".to_owned() },
                &scope,
                app,
            )
        })
        .unwrap();
    cx.run_until_parked();
    assert_eq!(
        editor.update(&mut cx, |v, cx| {
            v.actions(cx).updateDraft("[spec] Release plan".to_owned(), 2., "active".to_owned())
        }),
        ActionOutcome::Committed
    );
    assert_eq!(
        editor.update(&mut cx, |v, cx| v.actions(cx).submitSave()),
        ActionOutcome::Committed
    );
    cx.run_until_parked();

    if mode == "v1" {
        assert_eq!(store.0.get(), 1);
        editor.read_with(&cx, |view, _| {
            assert_eq!(view.projection().feedback().kind(), "saved");
            assert_eq!(
                view.projection().feedback().as_saved().unwrap().summary,
                "rec-1:[spec] Release plan[P2/active]"
            );
        });
    } else {
        assert_eq!(store.0.get(), 0);
        editor.read_with(&cx, |view, _| {
            assert_eq!(view.projection().feedback().kind(), "validation_error");
            let projection = view.projection();
            let err = projection.feedback().as_validation_error().unwrap();
            assert_eq!(err.code, "missing-tag");
            assert_eq!(err.message, "Title must contain [ship]");
        });
        assert_eq!(
            editor.update(&mut cx, |v, cx| {
                v.actions(cx).updateDraft("[ship] Release plan".to_owned(), 4., "active".to_owned())
            }),
            ActionOutcome::Committed
        );
        assert_eq!(
            editor.update(&mut cx, |v, cx| v.actions(cx).submitSave()),
            ActionOutcome::Committed
        );
        cx.run_until_parked();
        assert_eq!(store.0.get(), 1);
        editor.read_with(&cx, |view, _| {
            assert_eq!(view.projection().feedback().kind(), "saved");
            assert_eq!(
                view.projection().feedback().as_saved().unwrap().summary,
                "rec-1:[ship] Release plan[P4/active]"
            );
        });
    }
    cx.quit();
}
`,
    'utf8'
  );

  // Configure pui manifest with real Cargo host commands: build, run, package.
  writeManifest(root, {
    target: 'gpui',
    outDir: 'src/generated',
    components: [{ source: 'src/app.proto.ts', export: 'RecordEditor', name: 'RecordEditor' }],
    bindings: {
      gpui: {
        'app.load-record': { path: 'crate::store::load_record' },
        'app.save-record': { path: 'crate::store::save_record' },
      },
    },
    host: {
      build: 'cargo check --tests',
      run: 'cargo test --test app_rule_trace',
      package: 'cargo build --lib',
    },
  });

  // Execute full pui run + pui package with rules.ts v1, then mutate ONLY rules.ts to v2!
  writeFileSync(path.join(root, 'src/rules.ts'), C45_RULES_V1, 'utf8');
  writeFileSync(path.join(root, 'rule-mode.txt'), 'v1\n', 'utf8');
  const gpuiRunV1 = await runPui(root, 'run');
  assert.equal(
    gpuiRunV1.status,
    0,
    `GPUI pui run v1 failed:\n${gpuiRunV1.stdout}\n${gpuiRunV1.stderr}`
  );
  const gpuiPkgV1 = await runPui(root, 'package');
  assert.equal(
    gpuiPkgV1.status,
    0,
    `GPUI pui package v1 failed:\n${gpuiPkgV1.stdout}\n${gpuiPkgV1.stderr}`
  );

  writeFileSync(path.join(root, 'src/rules.ts'), C45_RULES_V2, 'utf8');
  writeFileSync(path.join(root, 'rule-mode.txt'), 'v2\n', 'utf8');
  const gpuiRunV2 = await runPui(root, 'run');
  assert.equal(
    gpuiRunV2.status,
    0,
    `GPUI pui run v2 failed:\n${gpuiRunV2.stdout}\n${gpuiRunV2.stderr}`
  );
  const gpuiPkgV2 = await runPui(root, 'package');
  assert.equal(
    gpuiPkgV2.status,
    0,
    `GPUI pui package v2 failed:\n${gpuiPkgV2.stdout}\n${gpuiPkgV2.stderr}`
  );
});

test('authored C45 application source compiles in place for every exported prototype', () => {
  // The checked-in source is the golden corpus entry for the application; its
  // shared `./rules` module is supplied as the on-disk `rules.ts` it imports.
  const fixture = new URL('./fixtures/authoring-app-records/', import.meta.url);
  const file = fileURLToPath(new URL('app.proto.ts.txt', fixture));
  const program = createProtoProgram({
    rootNames: [file],
    project: fileURLToPath(new URL('tsconfig.json', fixture)),
    sourceOverrides: { [fileURLToPath(new URL('rules.ts', fixture))]: C45_RULES_V1 },
  });
  for (const [publicName, exportName] of [
    ['AsyncTabPanel', 'AsyncTabPanel'],
    ['RecordEditor', 'RecordEditor'],
    ['RecordsWorkspace', 'default'],
  ]) {
    const result = produceComponentIR(program, { fileName: file, publicName, exportName });
    assert.equal(result.status, 'produced', `${publicName}: ${JSON.stringify(result.diagnostics)}`);
  }
});
