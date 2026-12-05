import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  collectMatrixInteractiveFacts,
  matrixHostsReady,
  observeS4Startup,
  installS4InitJournal,
  collectMatrixReadinessDiagnostics,
} from './demo-matrix-observation';

const roles = ['button', 'textbox'];

function cell(state = 'loading') {
  let grid = document.querySelector('.demo-matrix__adapters');
  if (!grid) {
    document.body.innerHTML =
      '<article class="demo-matrix__item" id="textarea"><div class="demo-matrix__adapters"></div></article>';
    grid = document.querySelector('.demo-matrix__adapters')!;
  }
  const adapter = document.createElement('section');
  adapter.className = 'demo-matrix__adapter';
  adapter.innerHTML = `<div data-previewer-id="fixture" data-inited="1" data-projection-mode="fixed-family" data-projection-state="${state}"><div class="host"><span>Loading</span></div></div>`;
  grid.append(adapter);
  return {
    root: adapter.querySelector<HTMLElement>('[data-previewer-id]')!,
    host: adapter.querySelector<HTMLElement>('.host')!,
  };
}

function generation(host: HTMLElement, state: 'staging' | 'active') {
  const wrapper = document.createElement('div');
  wrapper.dataset.projectionGenerationState = state;
  wrapper.innerHTML =
    '<textarea role="textbox" aria-label="Notes"></textarea><div role="button">Focus</div><div role="button">Blur</div>';
  if (state === 'staging') {
    wrapper.inert = true;
    wrapper.setAttribute('aria-hidden', 'true');
    wrapper.style.opacity = '0';
  }
  host.append(wrapper);
  return wrapper;
}

function signatureCount() {
  const rows = collectMatrixInteractiveFacts(roles).textarea;
  expect(rows).toHaveLength(4);
  return new Set(
    rows.map((row) => row.map((control) => `${control.role}|${control.name}`).join('\n'))
  ).size;
}

beforeEach(() => {
  document.body.replaceChildren();
  // Explicit layout injection: staging remains non-zero-sized in the real
  // materializer. This unit suite tests sampling, not browser geometry/paint.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 20,
    bottom: 20,
    width: 20,
    height: 20,
    toJSON: () => ({}),
  });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('Demo Matrix committed projection observations', () => {
  it('rejects empty pages and initialized skeletons that satisfy the previous child-count wait', () => {
    expect(matrixHostsReady()).toBe(false);
    const cells = Array.from({ length: 4 }, () => cell());
    expect(
      cells.every(({ root, host }) => root.dataset.inited === '1' && host.childElementCount > 0)
    ).toBe(true);
    expect(matrixHostsReady()).toBe(false);
  });

  it('waits for a populated generic host to leave its startup mask before sampling', () => {
    const { root, host } = cell();
    root.removeAttribute('data-projection-mode');
    root.removeAttribute('data-projection-state');
    const style = document.createElement('style');
    style.textContent = readFileSync('apps/www/src/styles/site-startup.css', 'utf8');
    document.body.append(style);
    host.setAttribute('data-previewer-startup-pending', '');
    host.innerHTML = '<div role="button">Previous slide</div><div role="button">Next slide</div>';
    expect(host.childElementCount).toBeGreaterThan(0);
    expect(collectMatrixInteractiveFacts(roles).textarea).toEqual([[]]);
    expect(matrixHostsReady()).toBe(false);
    expect(collectMatrixReadinessDiagnostics(1).notReadyRows).toMatchObject([
      { hostReady: false, startupPending: true },
    ]);

    host.removeAttribute('data-previewer-startup-pending');
    expect(matrixHostsReady()).toBe(true);
    expect(collectMatrixReadinessDiagnostics(1).notReadyCount).toBe(0);
    expect(collectMatrixInteractiveFacts(roles).textarea).toEqual([
      [
        { role: 'button', name: 'Previous slide' },
        { role: 'button', name: 'Next slide' },
      ],
    ]);
  });

  it('rejects a laid-out staging tree until both ready and active are present', () => {
    const { root, host } = cell();
    const candidate = generation(host, 'staging');
    expect(candidate.querySelector('textarea')!.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(matrixHostsReady()).toBe(false);
    root.dataset.projectionState = 'ready';
    expect(matrixHostsReady()).toBe(false);
    candidate.dataset.projectionGenerationState = 'active';
    root.dataset.projectionState = 'loading';
    expect(matrixHostsReady()).toBe(false);
    root.dataset.projectionState = 'ready';
    expect(matrixHostsReady()).toBe(true);
  });

  it('does not count staged controls beside a committed generation', () => {
    for (let index = 0; index < 4; index++) {
      const { host } = cell('ready');
      generation(host, 'active');
      const staged = generation(host, 'staging');
      staged.querySelector('textarea')!.setAttribute('aria-label', `Uncommitted ${index}`);
    }
    expect(matrixHostsReady()).toBe(true);
    expect(signatureCount()).toBeLessThanOrEqual(1);
    expect(collectMatrixInteractiveFacts(roles).textarea.every((row) => row.length === 3)).toBe(
      true
    );
  });

  it('keeps the original parity assertion failing for a missing role after readiness', () => {
    const candidates = Array.from({ length: 4 }, () => generation(cell('ready').host, 'active'));
    expect(matrixHostsReady()).toBe(true);
    expect(signatureCount()).toBeLessThanOrEqual(1);
    candidates[1].querySelector('[role="button"]')!.removeAttribute('role');
    expect(matrixHostsReady()).toBe(true);
    expect(signatureCount()).toBe(2);
    expect(() => expect(signatureCount()).toBeLessThanOrEqual(1)).toThrow();
  });

  it('preserves accessible-name differences in active generations', () => {
    const candidates = Array.from({ length: 4 }, () => generation(cell('ready').host, 'active'));
    candidates[2].querySelector('textarea')!.setAttribute('aria-label', 'Wrong label');
    expect(matrixHostsReady()).toBe(true);
    expect(signatureCount()).toBe(2);
  });

  it('resolves accessible names from associated label elements', () => {
    const candidates = Array.from({ length: 4 }, () => generation(cell('ready').host, 'active'));
    // Replace the aria-label on the textarea with a <label for="..."> association.
    for (const [index, candidate] of candidates.entries()) {
      const textarea = candidate.querySelector('textarea')!;
      textarea.removeAttribute('aria-label');
      textarea.id = `notes-${index}`;
      const label = document.createElement('label');
      label.htmlFor = textarea.id;
      label.textContent = 'Protocol notes';
      candidate.appendChild(label);
    }
    expect(matrixHostsReady()).toBe(true);
    expect(signatureCount()).toBeLessThanOrEqual(1);
  });

  it('resolves accessible names from wrapping label elements', () => {
    const candidates = Array.from({ length: 4 }, () => generation(cell('ready').host, 'active'));
    // Replace the aria-label on the textarea with a wrapping <label>.
    for (const candidate of candidates) {
      const textarea = candidate.querySelector('textarea')!;
      textarea.removeAttribute('aria-label');
      const label = document.createElement('label');
      label.textContent = 'Wrapped notes';
      textarea.parentNode!.insertBefore(label, textarea);
      label.appendChild(textarea);
    }
    expect(matrixHostsReady()).toBe(true);
    expect(signatureCount()).toBeLessThanOrEqual(1);
  });

  it('maps native elements to their implicit ARIA roles for cross-adapter parity', () => {
    const candidates = Array.from({ length: 4 }, () => generation(cell('ready').host, 'active'));
    // Replace the textarea (explicit role="textbox") with a native input
    // in one adapter. The implicit role should still be "textbox".
    for (const candidate of candidates) {
      const textarea = candidate.querySelector('textarea')!;
      textarea.removeAttribute('role');
    }
    // Change one adapter to use a native <input type="text"> instead.
    const input = document.createElement('input');
    input.type = 'text';
    input.setAttribute('aria-label', 'Notes');
    candidates[1].querySelector('textarea')!.replaceWith(input);
    expect(matrixHostsReady()).toBe(true);
    // Both native <textarea> and <input type="text"> should map to "textbox".
    expect(signatureCount()).toBeLessThanOrEqual(1);
  });

  it('allows existing error assertions to observe a rendered failure and preserves legacy hosts', () => {
    const { root, host } = cell('error');
    host.innerHTML = '<pre>[Preview Error]\nmount failed</pre>';
    expect(matrixHostsReady()).toBe(true);
    expect(host.textContent).toContain('[Preview Error]');
    root.removeAttribute('data-projection-mode');
    host.innerHTML = '<button>Legacy control</button>';
    expect(matrixHostsReady()).toBe(true);
    host.replaceChildren();
    expect(matrixHostsReady()).toBe(false);
  });
});

describe('Demo Matrix native role and associated-name observations', () => {
  it.each([
    { attributes: 'size="1"', role: 'combobox' },
    { attributes: 'size="4"', role: 'listbox' },
    { attributes: 'multiple size="1"', role: 'listbox' },
    { attributes: 'multiple size="4"', role: 'listbox' },
  ])(
    'compares native select $attributes with its explicit $role realization',
    ({ attributes, role }) => {
      const native = generation(cell('ready').host, 'active');
      const explicit = generation(cell('ready').host, 'active');
      native.innerHTML = `<label for="native-select">Destination</label><select id="native-select" ${attributes}><option>First</option><option>Second</option></select>`;
      // Happy DOM 15 has no select.size IDL property. Supply only that native
      // input fact; the separate browser/AX suite uses real HTML without stubs.
      Object.defineProperty(native.querySelector('select'), 'size', {
        value: Number(native.querySelector('select')!.getAttribute('size')),
      });
      explicit.innerHTML = `<div role="${role}" aria-label="Destination" tabindex="0">First</div>`;
      expect(collectMatrixInteractiveFacts(['combobox', 'listbox']).textarea).toEqual([
        [{ role, name: 'Destination' }],
        [{ role, name: 'Destination' }],
      ]);
    }
  );

  it('combines associated native labels in document order and detects losing the second label', () => {
    const native = generation(cell('ready').host, 'active');
    const explicit = generation(cell('ready').host, 'active');
    native.innerHTML =
      '<label for="native-name">First</label><label for="native-name">Second</label><input id="native-name"><label for="native-name">Third</label>';
    explicit.innerHTML =
      '<span id="explicit-first">First</span><span id="explicit-second">Second</span><span id="explicit-third">Third</span><div role="textbox" aria-labelledby="explicit-first explicit-second explicit-third"></div>';
    const facts = () => collectMatrixInteractiveFacts(['textbox']).textarea;
    expect(facts()).toEqual([
      [{ role: 'textbox', name: 'First Second Third' }],
      [{ role: 'textbox', name: 'First Second Third' }],
    ]);
    native.querySelectorAll('label')[1]!.remove();
    expect(facts()[0]).toEqual([{ role: 'textbox', name: 'First Third' }]);
    expect(facts()[1]).toEqual([{ role: 'textbox', name: 'First Second Third' }]);
    expect(() => expect(facts()[0]).toEqual(facts()[1])).toThrow();
  });
});

describe('Demo Matrix read-only failure diagnostics', () => {
  it('identifies uninitialized and skeleton rows without changing readiness', () => {
    const { root, host } = cell('loading');
    root.dataset.inited = '0';
    const before = document.body.innerHTML;
    const facts = collectMatrixReadinessDiagnostics(4);
    expect(facts).toMatchObject({
      demos: 1,
      expectedPreviewers: 4,
      previewers: 1,
      initialized: 0,
      uninitializedCount: 1,
      notReadyCount: 1,
    });
    expect(facts.notReadyRows[0]).toMatchObject({
      demoId: 'textarea',
      previewerId: 'fixture',
      hostPresent: true,
      activeGenerations: 0,
      projectionState: 'loading',
    });
    expect(matrixHostsReady()).toBe(false);
    expect(host.childElementCount).toBe(1);
    expect(document.body.innerHTML).toBe(before);
  });
  it('separates initialized staging, committed active, unavailable and rendered errors', () => {
    const a = cell('ready');
    generation(a.host, 'staging');
    const b = cell('ready');
    generation(b.host, 'active');
    const c = cell('error');
    c.host.textContent = '[Preview Error] exact fixture failure';
    const unavailable = document.createElement('div');
    unavailable.className = 'demo-matrix__adapter';
    unavailable.dataset.unavailable = 'unsupported';
    document.body.append(unavailable);
    const facts = collectMatrixReadinessDiagnostics(4);
    expect(facts).toMatchObject({
      initialized: 3,
      expectedPreviewers: 3,
      unavailable: 1,
      uninitializedCount: 0,
      notReadyCount: 1,
    });
    expect(facts.notReadyRows[0].activeGenerations).toBe(0);
    expect(facts.previewErrors[0].previewError).toContain('exact fixture failure');
    expect(facts.notReadyRows.some((row) => row.previewError !== null)).toBe(false);
    expect(matrixHostsReady()).toBe(false);
    a.host.querySelector<HTMLElement>(
      '[data-projection-generation-state]'
    )!.dataset.projectionGenerationState = 'active';
    expect(collectMatrixReadinessDiagnostics(4).notReadyCount).toBe(0);
    expect(matrixHostsReady()).toBe(true);
  });
});

// The S4 journal observes the existing weaker child-count gate; it does not
// silently promote that gate to matrixHostsReady's committed projection rule.
describe('S4 original startup predicate observation', () => {
  beforeEach(() => {
    delete (window as any).__puiS4Startup;
  });

  it('retains the empty-page failure and initialized skeleton acceptance', () => {
    expect(observeS4Startup()).toBe(false);
    const { root } = cell();
    expect(observeS4Startup()).toBe(true);
    expect(matrixHostsReady()).toBe(false);
    expect((window as any).__puiS4Startup.last).toMatchObject({ ready: true, count: 1 });
    root.remove();
  });

  it('records the original first miss without querying its uninitialized host', () => {
    const { root } = cell();
    root.removeAttribute('data-inited');
    const query = vi.spyOn(root, 'querySelector');
    expect(observeS4Startup()).toBe(false);
    expect(query).not.toHaveBeenCalled();
    expect((window as any).__puiS4Startup.last.firstMissing).toEqual({
      previewerId: 'fixture',
      index: 0,
      inited: null,
      hostChildren: null,
    });
  });

  it('retains the empty-host failure and bounds changes while keeping the last sample', () => {
    const { root, host } = cell();
    host.replaceChildren();
    for (let index = 0; index < 40; index++) {
      root.dataset.previewerId = `fixture-${index}`;
      expect(observeS4Startup()).toBe(false);
    }
    const journal = (window as any).__puiS4Startup;
    expect(journal.changes).toHaveLength(32);
    expect(journal.dropped).toBe(8);
    expect(journal.last.firstMissing).toMatchObject({ previewerId: 'fixture-39', hostChildren: 0 });
  });

  it('keeps the original Boolean even when the observation slot cannot be read', () => {
    cell();
    Object.defineProperty(window, '__puiS4Startup', {
      configurable: true,
      get() {
        throw new Error('observer unavailable');
      },
    });
    expect(observeS4Startup()).toBe(true);
    delete (window as any).__puiS4Startup;
  });
});

function initJournalControl() {
  const rows: Array<Record<string, any>> = [];
  let deliver: (records: unknown[]) => void = () => {};
  let disconnected = 0;
  const attributes: Record<string, string> = { 'data-previewer-id': 'fixture', 'data-inited': '1' };
  const root = { getAttribute: (name: string) => attributes[name] ?? null };
  class Target {
    tagName = 'DIV';
    childElementCount = 3;
    parentElement = {
      getAttribute: (name: string) => (name === 'class' ? 'preview-wrapper' : null),
    };
    classList = { contains: (name: string) => name === 'host' };
    hasAttribute() {
      return false;
    }
    getAttribute(name: string) {
      return name === 'class' ? 'host' : null;
    }
    closest() {
      return root;
    }
  }
  const observedWindow: any = { addEventListener() {} };
  observedWindow.top = observedWindow;
  const observedDocument = {
    readyState: 'loading',
    addEventListener() {},
    querySelectorAll() {
      throw new Error('Whole-matrix query is not part of this observer');
    },
  };
  runInNewContext(`(${Function.prototype.toString.call(installS4InitJournal)})()`, {
    window: observedWindow,
    document: observedDocument,
    Element: Target,
    performance: { timeOrigin: 10, now: () => 12 },
    MutationObserver: class {
      constructor(callback: typeof deliver) {
        deliver = callback;
      }
      observe() {}
      disconnect() {
        disconnected++;
      }
    },
    console: { info: (_marker: string, text: string) => rows.push(JSON.parse(text)) },
  });
  return {
    rows,
    state: observedWindow.__puiS4InitJournal,
    deliver: (count: number) =>
      deliver(
        Array.from({ length: count }, () => ({
          target: new Target(),
          type: 'childList',
          attributeName: null,
        }))
      ),
    disconnected: () => disconnected,
  };
}

describe('S4 init observation retention', () => {
  it('serializes without imports and binds a host through its actual previewer ancestor', () => {
    const control = initJournalControl();
    control.deliver(1);
    expect(control.rows[1]).toMatchObject({
      stage: 'mutation-delivery',
      hostChildren: 3,
      parentPreviewerId: null,
      rootId: 'fixture',
      rootInited: '1',
    });
    expect(control.state.observerErrors).toBe(0);
  });

  it('bounds each delivered batch and stops at the total emit cap', () => {
    const control = initJournalControl();
    control.deliver(20);
    expect(control.state.examinedRecords).toBe(8);
    expect(control.state.skippedBatchRecords).toBe(12);
    for (let index = 0; index < 16; index++) control.deliver(8);
    expect(control.rows).toHaveLength(128);
    expect(control.state.stoppedAtCap).toBe(true);
    expect(control.disconnected()).toBeGreaterThan(0);
  });
});

describe('S4 missing-host ownership observation', () => {
  it('retains the failure while identifying the declared owner and adjacent pending state', () => {
    delete (window as any).__puiS4Startup;
    const { root, host } = cell('loading');
    root.dataset.demoId = 'demo-base-accordion';
    root.dataset.initialRuntime = 'wc';
    host.replaceChildren();
    host.setAttribute('data-previewer-startup-pending', '');
    host.setAttribute('inert', '');
    expect(observeS4Startup()).toBe(false);
    const journal = (window as any).__puiS4Startup;
    expect(journal.last.firstMissing).toEqual({
      previewerId: 'fixture',
      index: 0,
      inited: '1',
      hostChildren: 0,
    });
    expect(journal.last.firstMissingOwner).toEqual({
      demoId: 'demo-base-accordion',
      prototypeId: null,
      declaredRuntime: 'wc',
      projectionMode: 'fixed-family',
      projectionState: 'loading',
      mounting: null,
      hostTag: 'DIV',
      hostOwner: 'fixture',
      startupPending: true,
      hostOwnInert: true,
      hostText: '',
    });
    root.dataset.projectionState = 'error';
    expect(observeS4Startup()).toBe(false);
    expect(journal.changes).toHaveLength(2);
    expect(journal.last.firstMissingOwner.projectionState).toBe('error');
  });
});
