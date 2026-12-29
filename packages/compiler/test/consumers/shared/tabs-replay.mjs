// Shared by generated Tabs consumers. The input recording carries no expected output.
// Each host must match the independently specified history, including outstanding requests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { openTabsServer } from '../react/tabs-server.mjs';

export const replayFile = new URL('../../fixtures/tabs-replay.json', import.meta.url);
export const recording = JSON.parse(readFileSync(replayFile, 'utf8'));
const staleLabel = 'Selection changed; reload requested content';
const ALPHA = 'Amber field notes';
const BETA = 'Blue archive';
const MISSING = 'No document for missing';

const loading = (requested) => ({ kind: 'loading', requested });
const ready = (selected, text) => ({ kind: 'ready', selected, text });
const failed = (selected, message) => ({
  kind: 'failed',
  selected,
  failure: { kind: 'unavailable', message },
});
const stale = (requested, current) => ({ kind: 'stale', requested, current });
const cancelled = () => ({ kind: 'cancelled' });

function labelOf(panelState) {
  switch (panelState.kind) {
    case 'idle':
      return 'Idle';
    case 'loading':
      return 'Loading';
    case 'ready':
      return panelState.text;
    case 'failed':
      return panelState.failure.message;
    case 'stale':
      return staleLabel;
    case 'cancelled':
      return 'Cancelled';
    default:
      throw new Error(`Unknown panel state ${panelState.kind}`);
  }
}

export function expectedTrace() {
  const trace = [];
  const requests = [];
  const record = (step, panelState) =>
    trace.push({
      step,
      panel: panelState,
      label: labelOf(panelState),
      requests: structuredClone(requests),
    });
  const atIssue = (panelState) => ({ panel: panelState, label: labelOf(panelState) });
  const pending = (selected, panelState) => {
    const request = { selected, atIssue: atIssue(panelState), result: null, withdrawn: false };
    requests.push(request);
    return request;
  };

  const loadingAlpha = loading('alpha');
  const first = pending('alpha', loadingAlpha);
  record('mount', loadingAlpha);
  record('rebound-pending', loadingAlpha);
  first.result = { kind: 'ok', value: ALPHA };
  record('stale-late-completion', stale('alpha', 'beta'));

  const loadingBeta = loading('beta');
  const beta = pending('beta', loadingBeta);
  record('loading-beta', loadingBeta);
  beta.result = { kind: 'ok', value: BETA };
  record('ready-beta', ready('beta', BETA));

  record('select-missing', ready('beta', BETA));
  const loadingMissing = loading('missing');
  const missing = pending('missing', loadingMissing);
  record('loading-missing', loadingMissing);
  missing.result = { kind: 'err', message: MISSING };
  record('failed-business', failed('missing', MISSING));

  record('select-alpha', failed('missing', MISSING));
  const old = pending('alpha', loadingAlpha);
  record('latest-first-loading', loadingAlpha);
  record('select-beta', loadingAlpha);
  const loadingBetaAgain = loading('beta');
  const current = pending('beta', loadingBetaAgain);
  record('latest-superseded-loading', loadingBetaAgain);
  current.result = { kind: 'ok', value: BETA };
  record('latest-ready', ready('beta', BETA));
  old.result = { kind: 'ok', value: ALPHA };
  record('latest-late-ignored', ready('beta', BETA));

  const stopped = pending('beta', loadingBetaAgain);
  record('loading-cancel', loadingBetaAgain);
  stopped.withdrawn = true;
  record('cancelled-transport-closed', cancelled());
  const late = pending('beta', loadingBeta);
  record('loading-uncancellable', loadingBeta);
  record('cancelled', cancelled());
  late.result = { kind: 'ok', value: BETA };
  record('cancelled-late', cancelled());

  const retired = pending('beta', loadingBeta);
  record('retiring-pending', loadingBeta);
  const fresh = pending('alpha', loadingAlpha);
  record('replacement-loading', loadingAlpha);
  fresh.result = { kind: 'ok', value: ALPHA };
  record('replacement-ready', ready('alpha', ALPHA));
  retired.result = { kind: 'ok', value: BETA };
  record('retired-late-ignored', ready('alpha', ALPHA));
  return trace;
}

function firstDifference(actual, expected) {
  for (let index = 0; index < Math.max(actual.length, expected.length); index++) {
    if (!isDeepStrictEqual(actual[index], expected[index])) return index;
  }
  return -1;
}

// Mutate only the emitted guard. The input and the oracle stay identical.
export function invertWebGuard(panel) {
  const guard = 'if (current !== requested) {';
  assert.equal(panel.split(guard).length, 2);
  return panel.replace(guard, 'if (current === requested) {');
}

export function checkInvertedGuard(host, trace, expected) {
  assert.equal(trace.length, expected.length, host);
  const index = expected.findIndex(({ step }) => step === 'stale-late-completion');
  assert.notEqual(index, -1, host);
  assert.equal(firstDifference(trace, expected), index, host);
  assert.deepEqual(
    trace[index],
    { ...expected[index], panel: ready('beta', ALPHA), label: ALPHA },
    host
  );
}

export function checkTrace(host, actual, expected) {
  const index = firstDifference(actual, expected);
  if (index < 0) return;
  const step = expected[index]?.step ?? actual[index]?.step;
  assert.deepEqual(
    actual[index],
    expected[index],
    `${host} first diverged at step ${index + 1} (${step})\nexpected: ${JSON.stringify(expected[index])}\nactual: ${JSON.stringify(actual[index])}`
  );
}

async function settle(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)));
      })
  );
}

async function waitCalls(page, count) {
  await page.waitForFunction((expected) => window.tabsTrace.calls().length >= expected, count);
  const observed = await page.evaluate(() => ({
    calls: window.tabsTrace.calls(),
    unexpected: window.tabsTrace.unexpectedCalls(),
  }));
  assert.deepEqual(observed.unexpected, []);
  assert.equal(observed.calls.length, count);
}

async function waitDelivery(page, index, delivery) {
  await page.waitForFunction(
    ({ index, delivery }) => window.tabsTrace.calls()[index]?.delivery === delivery,
    { index, delivery }
  );
}

async function snapshot(page, step, count) {
  await waitCalls(page, count);
  await settle(page);
  await waitCalls(page, count);
  return page.evaluate((step) => {
    const current = window.tabsTrace.snapshot();
    if (!current) throw new Error('the panel is not mounted');
    const labels = document.querySelectorAll('#panel-surface section');
    if (labels.length !== 1 || labels[0].textContent !== current.label) {
      throw new Error('Rendered Tabs label disagrees with the published panel');
    }
    const requests = window.tabsTrace.calls().map((call) => ({
      selected: call.selected,
      withdrawn: call.delivery === 'rejected',
      atIssue: call.atIssue ? { panel: call.atIssue.panel, label: call.atIssue.label } : null,
      result:
        call.result === null
          ? null
          : call.result.kind === 'ok'
            ? { kind: 'ok', value: call.result.value }
            : { kind: 'err', message: call.result.error.message },
    }));
    return { step, panel: current.panel, label: current.label, requests };
  }, step);
}

export async function replayBrowser(host, browser, script) {
  const cleanups = [];
  const server = await openTabsServer({ after: (cleanup) => cleanups.push(cleanup) });
  let context;
  try {
    context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(server.origin);
    await page.addScriptTag({ content: script });
    const trace = [];
    const enqueue = (resource, cancellable) =>
      page.evaluate(({ path, cancellable }) => window.tabsTrace.enqueue(path, cancellable), {
        path: resource.path,
        cancellable,
      });

    const resources = [];
    let selection;
    for (const [step, action] of recording) {
      try {
        switch (action.op) {
          case 'mount':
          case 'replace':
          case 'reload': {
            const reload = action.op === 'reload';
            if (!reload) selection = action.selected;
            const resource = server.resource(
              selection,
              { alpha: ALPHA, beta: BETA, missing: MISSING }[selection],
              { status: selection === 'missing' ? 404 : 200 }
            );
            const cancellable = reload ? action.cancellable : true;
            await enqueue(resource, cancellable);
            if (reload) {
              assert.equal(await page.evaluate(() => window.tabsTrace.reload()), 'committed');
            } else {
              if (action.op === 'replace') {
                await page.evaluate(() => {
                  window.tabsTrace.remember();
                  window.tabsTrace.remove();
                });
                await settle(page);
                assert.deepEqual(await page.evaluate(() => window.tabsTrace.savedAfterRemoval()), {
                  read: 'disposed',
                  reload: 'disposed',
                });
              }
              await page.evaluate((key) => window.tabsTrace.mountPanel(key), selection);
            }
            assert.equal(await resource.requested(), selection);
            resources.push({ resource, cancellable });
            break;
          }
          case 'rebind':
            selection = action.selected;
            await page.evaluate((key) => window.tabsTrace.replaceProvider(key), selection);
            break;
          case 'release':
            resources[action.request].resource.release();
            await waitDelivery(page, action.request, 'returned');
            break;
          case 'cancel': {
            const { resource, cancellable } = resources.at(-1);
            // Observe the loader's signal in the action's own turn. A transport
            // without cancellation support ignores that signal and returns later.
            const cancellation = await page.evaluate(() => {
              const before = window.tabsTrace.calls().at(-1);
              const status = window.tabsTrace.cancel();
              const { aborted, reason } = window.tabsTrace.calls().at(-1);
              return {
                pending: before.delivery === 'pending' && !before.aborted,
                status,
                aborted,
                reason,
              };
            });
            assert.deepEqual(cancellation, {
              pending: true,
              status: 'committed',
              aborted: true,
              reason: { status: 'cancelled' },
            });
            if (cancellable) {
              await waitDelivery(page, resources.length - 1, 'rejected');
              assert.deepEqual(await resource.closed(), { finished: false });
            }
            break;
          }
          default:
            assert.fail(`Unknown Tabs operation ${action.op}`);
        }
        trace.push(await snapshot(page, step, resources.length));
      } catch (cause) {
        throw new Error(`${host} replay failed at ${step}`, { cause });
      }
    }
    assert.deepEqual(errors, []);
    return trace;
  } finally {
    await context?.close();
    for (const cleanup of cleanups.reverse()) await cleanup();
  }
}
