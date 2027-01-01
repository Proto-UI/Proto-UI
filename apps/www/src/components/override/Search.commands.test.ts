import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrutalistButton } from '../../generated/compiled/wc/brutalist-button';
import { DuostrapButton } from '../../generated/compiled/wc/duostrap-button';
import { ShadcnButton } from '../../generated/compiled/wc/shadcn-button';
import { siteSearchShortcutLabel } from '../site-search-shortcut';
import { PREFERRED_ADAPTER_EVENT } from '../adapter-preference';
import { searchCommandParticipant, initDocumentationSearchCommands } from '../site-search-commands';
import type * as ProjectionScopeModule from '../PrototypePreviewer/projection-scope';
import type {
  ProjectionScopeController,
  ProjectionScopeMaterializeRequest,
  ProjectionScopeSnapshot,
} from '../PrototypePreviewer/projection-scope';
import { styleTokens } from '../../../test/helpers/style-tokens';
vi.setConfig({ testTimeout: 20_000 });

type RuntimeRequestObservation = {
  root: HTMLElement;
  owner: string;
  runtime: string;
  before: ProjectionScopeSnapshot;
  materializationStart: number;
  requestedAtMs: number;
  pending: Promise<ProjectionScopeSnapshot>;
};
type RuntimeScopeObservation = {
  controller: ProjectionScopeController;
  root: HTMLElement | null;
  mount: HTMLElement | null;
  kind: 'command' | 'dialog' | null;
  materializations: ProjectionScopeMaterializeRequest[];
  requests: RuntimeRequestObservation[];
};
type RuntimeScopes = {
  roots: WeakMap<HTMLElement, Set<RuntimeScopeObservation>>;
  materializing: {
    scope: RuntimeScopeObservation;
    request: ProjectionScopeMaterializeRequest;
  } | null;
};
const runtimeScopes = vi.hoisted(
  (): RuntimeScopes => ({
    roots: new WeakMap<HTMLElement, Set<RuntimeScopeObservation>>(),
    materializing: null,
  })
);
vi.mock('../PrototypePreviewer/projection-scope', async (original) => {
  const actual = await original<typeof ProjectionScopeModule>();
  return {
    ...actual,
    createProjectionScopeController(
      options: Parameters<typeof actual.createProjectionScopeController>[0]
    ) {
      let scope!: RuntimeScopeObservation;
      const controller = actual.createProjectionScopeController({
        ...options,
        materialize(request) {
          scope.materializations.push(request);
          const previous = runtimeScopes.materializing;
          runtimeScopes.materializing = { scope, request };
          try {
            return options.materialize(request);
          } finally {
            runtimeScopes.materializing = previous;
          }
        },
      });
      scope = {
        controller,
        root: null,
        mount: null,
        kind: null,
        materializations: [],
        requests: [],
      };
      const request = controller.request;
      vi.spyOn(controller, 'request').mockImplementation(function (
        this: ProjectionScopeController,
        patch,
        requestOptions
      ) {
        const { root, mount } = scope;
        if (!root || !mount) return request.call(this, patch, requestOptions);
        const owner = mount.dataset.projectionOwner;
        if (!owner) throw new Error('Observed Search scope requires its actual projection owner');
        const before = controller.getSnapshot();
        const materializationStart = scope.materializations.length;
        const requestedAtMs = performance.now();
        const pending = request.call(this, patch, requestOptions);
        scope.requests.push({
          root,
          owner,
          runtime: patch.runtimeId ?? before.selection.runtimeId,
          before,
          materializationStart,
          requestedAtMs,
          pending,
        });
        // Keep the real controller, receiver and exact original completion Promise.
        return pending;
      });
      return controller;
    },
  };
});

function observeSearchMaterialization(
  root: HTMLElement,
  mount: HTMLElement,
  kind: 'command' | 'dialog',
  request: ProjectionScopeMaterializeRequest
) {
  const active = runtimeScopes.materializing;
  if (!active || active.request !== request)
    throw new Error('Search materialization must belong to its actual scope request');
  const { scope } = active;
  if (scope.root && (scope.root !== root || scope.mount !== mount || scope.kind !== kind))
    throw new Error('A Search scope cannot change its root, mount or owner role');
  scope.root = root;
  scope.mount = mount;
  scope.kind = kind;
  let scopes = runtimeScopes.roots.get(root);
  if (!scopes) runtimeScopes.roots.set(root, (scopes = new Set()));
  scopes.add(scope);
}

// Observe the actual public composition context without replacing host handles,
// setup behavior, its return cleanup, or the original factory contract.
const compositionContexts = vi.hoisted(
  () => new WeakMap<HTMLElement, import('../PrototypePreviewer/demo-types').DemoSetupContext>()
);
vi.mock('../site-search-composition', async (original) => {
  const actual = await original<typeof import('../site-search-composition')>();
  return {
    ...actual,
    createSiteSearchComposition(...args: Parameters<typeof actual.createSiteSearchComposition>) {
      const composition = actual.createSiteSearchComposition(...args);
      const setup = composition.demo.setup;
      if (!setup) throw new Error('Search composition must retain its real setup');
      composition.demo.setup = (context) => {
        const root = context.refs.dialog;
        if (!root) throw new Error('Search setup requires its actual DialogRoot');
        const previous = compositionContexts.get(root);
        if (previous && previous !== context)
          throw new Error('DialogRoot cannot belong to two setup contexts');
        const result = setup(context);
        compositionContexts.set(root, context);
        return result;
      };
      return composition;
    },
  };
});
const resourceBoundary = vi.hoisted(() => ({
  current: null as null | { fetch: typeof fetch; importModule(url: string): Promise<unknown> },
}));
vi.mock('../site-pagefind-resource', async (original) => {
  const actual = await original<typeof import('../site-pagefind-resource')>();
  return {
    ...actual,
    createSitePagefindResource(options: Parameters<typeof actual.createSitePagefindResource>[0]) {
      if (!resourceBoundary.current) throw new Error('Missing test resource boundary');
      return actual.createSitePagefindResource({ ...options, ...resourceBoundary.current });
    },
  };
});
vi.mock('../PrototypePreviewer/runtimes/react-runtime', async (original) => {
  const actual = await original<typeof import('../PrototypePreviewer/runtimes/react-runtime')>();
  const { createRequire } = await import('node:module');
  const { resolve } = await import('node:path');
  const require = createRequire(resolve('packages/adapters/react/package.json'));
  return {
    ...actual,
    loadReact: async () => ({
      React: require('react'),
      ReactDOM: { ...require('react-dom'), ...require('react-dom/client') },
    }),
  };
});
vi.mock('../PrototypePreviewer/runtimes/vue-runtime', async (original) => {
  const actual = await original<typeof import('../PrototypePreviewer/runtimes/vue-runtime')>();
  const { createRequire } = await import('node:module');
  const { resolve } = await import('node:path');
  const require = createRequire(resolve('packages/adapters/vue/package.json'));
  return { ...actual, loadVue: async () => require('vue') };
});
vi.mock('../PrototypePreviewer/runtimes/vue2-runtime', async (original) => {
  const actual = await original<typeof import('../PrototypePreviewer/runtimes/vue2-runtime')>();
  const { createRequire } = await import('node:module');
  const { resolve } = await import('node:path');
  const require = createRequire(resolve('packages/adapters/vue2/package.json'));
  return { ...actual, loadVue2: async () => require('vue') };
});
vi.mock('../PrototypePreviewer/projection-theme', async (original) => ({
  ...(await original<typeof import('../PrototypePreviewer/projection-theme')>()),
  resolveProjectionThemeSurfaceStyle: () => ({
    '--pui-background': '#fff',
    '--pui-foreground': '#111',
  }),
  applyProjectionThemeSurfaceStyle: () => {},
  watchProjectionThemeSurfaceStyle: (
    _family: unknown,
    _root: unknown,
    change: (theme: Record<string, string>) => void
  ) => {
    change({ '--pui-background': '#fff', '--pui-foreground': '#111' });
    return () => {};
  },
}));

const source = readFileSync('apps/www/src/components/override/Search.astro', 'utf8');
const start = source.indexOf('<script>');
const end = source.indexOf('</script>', start);
if (start < 0 || end < 0) throw new Error('Search must retain its client script');
const script = source.slice(start + '<script>'.length, end);
const parsed = ts.createSourceFile('Search-client.ts', script, ts.ScriptTarget.Latest, true);
const clientClass = parsed.statements.find(
  (node) => ts.isClassDeclaration(node) && node.name?.text === 'SiteSearch'
);
if (!clientClass) throw new Error('Search must retain its real owner class');
// AST-select the actual class, not formatting-sensitive import or native-dialog rewrites.
const executable = ts.transpileModule(
  `${ts.createPrinter().printNode(ts.EmitHint.Unspecified, clientClass, parsed)}\nreturn SiteSearch;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }
).outputText;
const cleanup: Array<() => void | Promise<void>> = [];
let serial = 0;
const settle = async () => {
  for (let turn = 0; turn < 30; turn++) await Promise.resolve();
};
const copy = {
  title: 'Search',
  description: 'Search documentation',
  placeholder: 'Search',
  hint: 'Type query',
  loading: 'Loading',
  empty: 'No results',
  error: 'Unavailable',
  retry: 'Retry',
  more: 'More',
  close: 'Close search',
  count: '{count} documents',
};

// Test-only transparent completion observation. Return the exact original Promise;
// a call, an in-flight Promise or a rejected cleanup is not completed retirement.
function observeSuccessfulDestroy(owner: { destroy(): Promise<void> }) {
  let completed = false;
  const original = owner.destroy;
  vi.spyOn(owner, 'destroy').mockImplementation(function (this: typeof owner) {
    const pending = original.call(this);
    void pending.then(
      () => {
        completed = true;
      },
      () => {}
    );
    return pending;
  });
  return () => completed;
}

async function mount(
  family: 'shadcn' | 'brutalist' | 'duostrap',
  firstProbeOK = true,
  inHeader = false
) {
  const root = document.createElement(`public-search-test-${++serial}`);
  root.dataset.searchComposition = 'command-dialog';
  root.dataset.searchStyle = 'rhea';
  root.dataset.searchInitialFamily = family;
  if (inHeader) root.dataset.siteHeader = '';
  root.dataset.searchCopy = JSON.stringify(copy);
  root.dataset.pagefindBundle = '/pagefind/';
  root.dataset.openLabel = 'Search';
  root.dataset.ctrlLabel = 'Ctrl';
  root.innerHTML =
    '<div data-search-composition-mount><div data-search-command-mount="open"></div><div data-search-dialog-mount></div></div>';
  document.body.append(root);
  let probeOK = firstProbeOK;
  const fetchIndex = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) => ({ ok: probeOK }) as Response
  );
  const search = vi.fn(async (query: string) => ({
    results: [
      {
        id: query,
        data: async () => ({ url: `/docs/${query}`, meta: { title: `Result ${query}` } }),
      },
    ],
  }));
  const configure = vi.fn(async () => {});
  const loadRuntime = vi.fn(async () => ({ search, options: configure }));
  resourceBoundary.current = {
    fetch: fetchIndex as unknown as typeof fetch,
    importModule: loadRuntime,
  };
  let docs!: ReturnType<typeof initDocumentationSearchCommands>;
  let destroyCompleted = () => false;
  const constructor = new Function(
    'searchCommandParticipant',
    'initDocumentationSearchCommands',
    'HTMLElement',
    executable
  )(
    searchCommandParticipant,
    (participant: Parameters<typeof initDocumentationSearchCommands>[0]) => {
      const materialize = participant.materialize;
      vi.spyOn(participant, 'materialize').mockImplementation(function (
        this: typeof participant,
        request,
        namespace
      ) {
        const mount = participant.mounts[0];
        if (!mount) throw new Error('Search requires its real command mount');
        observeSearchMaterialization(participant.root, mount, 'command', request);
        return materialize.call(this, request, namespace);
      });
      const materializeDialog = participant.materializeDialog;
      vi.spyOn(participant, 'materializeDialog').mockImplementation(function (
        this: typeof participant,
        request,
        namespace,
        options
      ) {
        const mount = participant.root.querySelector<HTMLElement>('[data-search-dialog-mount]');
        if (!mount) throw new Error('Search requires its real Dialog mount');
        observeSearchMaterialization(participant.root, mount, 'dialog', request);
        return materializeDialog.call(this, request, namespace, options);
      });
      docs = initDocumentationSearchCommands(participant);
      destroyCompleted = observeSuccessfulDestroy(docs);
      return docs;
    },
    HTMLElement
  );
  let disposed = false;
  const initialize = () => {
    disposed = false;
    return constructor.prototype.connectedCallback.call(root);
  };
  const dispose = () => {
    const result = constructor.prototype.disconnectedCallback.call(root);
    disposed = true;
    return result;
  };
  initialize();
  await docs.ready;
  await settle();
  const ref = (name: string) => {
    const dialogMount = root.querySelector<HTMLElement>('[data-search-dialog-mount]')!;
    const owner = dialogMount.dataset.projectionOwner;
    // Every ref this fixture observes belongs to the public Dialog's own lazy
    // scope.  Portaled dialog content (mask, panel, close, input) carries
    // data-projection-owner and data-projection-generation from
    // stampProjectionSurfaces, but lives outside any generation host, so the
    // closest-host fallback cannot reach it.  Resolve the active dialog
    // generation from the dialog mount's own hosts and match it directly.
    const activeDialogGens = new Set(
      [...dialogMount.querySelectorAll<HTMLElement>('[data-projection-generation-host]')]
        .filter((host) => host.dataset.projectionGenerationState === 'active')
        .map((host) => host.dataset.projectionGenerationHost)
    );
    return [...document.querySelectorAll<HTMLElement>('[data-demo-ref]')].find((node) => {
      if (node.dataset.demoRef !== name || node.dataset.projectionOwner !== owner) return false;
      // A staging generation must never satisfy a live observation, so the
      // opener's unrelated generation counter is not a matching fact.
      if (
        node.dataset.projectionGeneration &&
        activeDialogGens.has(node.dataset.projectionGeneration)
      )
        return true;
      const host = node.closest<HTMLElement>('[data-projection-generation-host]');
      return host?.dataset.projectionGenerationState === 'active';
    });
  };
  cleanup.push(async () => {
    dispose();
    await docs.destroy();
    root.remove();
  });
  return {
    root,
    fetchIndex,
    loadRuntime,
    configure,
    search,
    ref,
    initialize,
    dispose,
    get docs() {
      return docs;
    },
    get trigger() {
      return root.querySelector<HTMLElement>(
        '[data-projection-generation-state="active"] [data-open-modal]'
      )!;
    },
    get close() {
      return ref('close')!;
    },
    get retry() {
      return ref('search-page-action');
    },
    get open() {
      const dialog = ref('dialog');
      // Only explicit owner retirement is absence, never infer a closed live
      // Dialog from a not-yet-mounted or already-detached Content view.
      if ((disposed || destroyCompleted()) && !dialog) return false;
      // The dialog is materialized lazily on first open; before that the
      // closed state is the only observable value.
      if (!dialog) return false;
      const context = compositionContexts.get(dialog);
      if (!context || context.refs.dialog !== dialog)
        throw new Error('Missing current DialogRoot context');
      const state = context.api.getExposes('dialog')?.open as { get(): boolean } | undefined;
      if (!state) throw new Error('DialogRoot must expose its real open state');
      return state.get();
    },
    get present() {
      const panel = ref('panel');
      return !!panel?.isConnected && !panel.hasAttribute('data-pui-view-detached');
    },
    get input() {
      const query = ref('query');
      return (query?.matches('input') ? query : query?.querySelector('input')) as
        | HTMLInputElement
        | undefined;
    },
    setProbe(value: boolean) {
      probeOK = value;
    },
    holdProbe() {
      let release!: () => void;
      fetchIndex.mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            release = () => resolve({ ok: probeOK } as Response);
          })
      );
      return () => release();
    },
    async runtime(runtime: string) {
      const scopes = [...(runtimeScopes.roots.get(root) ?? [])].filter(
        (scope) => scope.controller.getSnapshot().phase !== 'destroyed'
      );
      expect(scopes.filter((scope) => scope.kind === 'command')).toHaveLength(1);
      const boundaries = scopes.map((scope) => ({ scope, requestCount: scope.requests.length }));
      document.dispatchEvent(
        new CustomEvent(PREFERRED_ADAPTER_EVENT, { detail: { adapter: runtime } })
      );
      // The preference notification starts real asynchronous host transactions.
      // Await those original operations within the existing test case bound;
      // a second refresh would supersede them and a polling deadline is unrelated.
      await Promise.all(
        boundaries.map(async ({ scope, requestCount }) => {
          const requests = scope.requests.slice(requestCount);
          expect(requests).toHaveLength(1);
          const observed = requests[0]!;
          expect(observed.root).toBe(root);
          expect(observed.runtime).toBe(runtime);
          expect(observed.before.phase).toBe('ready');
          const committed = await observed.pending;
          const completionObservedAtMs = performance.now();
          const materialized = scope.materializations.slice(observed.materializationStart);
          if (observed.before.selection.runtimeId === runtime) {
            expect(materialized).toHaveLength(0);
            expect(committed.generation).toBe(observed.before.generation);
          } else {
            expect(materialized).toHaveLength(1);
            expect(materialized[0]!.selection.runtimeId).toBe(runtime);
            expect(committed.generation).toBe(materialized[0]!.generation);
            expect(committed.generation).toBeGreaterThan(observed.before.generation);
          }
          expect(scope.requests).toHaveLength(requestCount + 1);
          expect(committed.phase).toBe('ready');
          expect(committed.selection.runtimeId).toBe(runtime);
          expect(scope.controller.getSnapshot()).toEqual(committed);
          const mount = scope.mount;
          if (!mount) throw new Error('Completed Search request lost its observed mount');
          expect(mount.dataset.projectionOwner).toBe(observed.owner);
          const hosts = [
            ...mount.querySelectorAll<HTMLElement>('[data-projection-generation-host]'),
          ].filter(
            (host) =>
              host.dataset.projectionOwnerHost === observed.owner &&
              host.dataset.projectionGenerationState === 'active'
          );
          expect(hosts).toHaveLength(1);
          expect(hosts[0]!.dataset.projectionGenerationHost).toBe(String(committed.generation));
          expect(hosts[0]!.inert).toBe(false);
          const surface = [
            ...hosts[0]!.querySelectorAll<HTMLElement>('[data-projection-scope]'),
          ].find((element) => element.dataset.projectionScope === observed.owner);
          if (!surface) {
            throw new Error(`Completed Search request has no scope for ${observed.owner}`);
          }
          expect(surface.dataset.projectionGeneration).toBe(String(committed.generation));
          expect(surface.dataset.projectionRuntime).toBe(runtime);
          console.info('[Search runtime request completion]', {
            root: root.localName,
            kind: scope.kind,
            owner: observed.owner,
            runtime,
            previousGeneration: observed.before.generation,
            committedGeneration: committed.generation,
            requestedAtMs: observed.requestedAtMs,
            completionObservedAtMs,
            clock:
              'Vitest worker performance.now(); completion observation after actual commit/retirement, not a native commit timestamp',
          });
        })
      );
      expect(root.dataset.searchRuntime).toBe(runtime);
      await settle();
    },
  };
}
afterEach(async () => {
  vi.useRealTimers();
  const errors: unknown[] = [];
  for (const dispose of cleanup.splice(0).reverse()) {
    try {
      await dispose();
    } catch (error) {
      errors.push(error);
    }
  }
  document.body.replaceChildren();
  resourceBoundary.current = null;
  vi.restoreAllMocks();
  if (errors.length) throw new AggregateError(errors, 'Search command cleanup failed');
});
const click = (button: HTMLElement) =>
  (button.querySelector('path') ?? button).dispatchEvent(
    new MouseEvent('click', { bubbles: true, composed: true })
  );
const hover = (trigger: HTMLElement) =>
  trigger.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
const shortcut = (meta = false) =>
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'k', ctrlKey: !meta, metaKey: meta, cancelable: true })
  );
function type(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

describe('successful destroy observation used by the real Search fixture', () => {
  it('keeps synchronous throw as failure, not retirement', () => {
    const error = new Error('synchronous cleanup failure');
    const owner = {
      destroy(): Promise<void> {
        throw error;
      },
    };
    const completed = observeSuccessfulDestroy(owner);
    expect(() => owner.destroy()).toThrow(error);
    expect(completed()).toBe(false);
  });
  it('returns the same rejected Promise without marking retirement', async () => {
    const error = new Error('asynchronous cleanup failure');
    let reject!: (error: Error) => void;
    const pending = new Promise<void>((_resolve, fail) => {
      reject = fail;
    });
    const owner = {
      destroy() {
        return pending;
      },
    };
    const completed = observeSuccessfulDestroy(owner);
    const actual = owner.destroy();
    expect(actual).toBe(pending);
    expect(completed()).toBe(false);
    reject(error);
    await expect(actual).rejects.toBe(error);
    expect(completed()).toBe(false);
  });
  it('marks retirement only after the original Promise fulfills and preserves receiver', async () => {
    let resolve!: () => void;
    const pending = new Promise<void>((done) => {
      resolve = done;
    });
    const owner = {
      destroy() {
        expect(this).toBe(owner);
        return pending;
      },
    };
    const completed = observeSuccessfulDestroy(owner);
    const actual = owner.destroy();
    expect(actual).toBe(pending);
    expect(completed()).toBe(false);
    resolve();
    await actual;
    expect(completed()).toBe(true);
  });
});

describe('public Search intent and resource lifetime', () => {
  it('does no backend work without intent, then coalesces hover/open without opening during preparation', async () => {
    const f = await mount('shadcn');
    expect(f.fetchIndex).not.toHaveBeenCalled();
    const release = f.holdProbe();
    hover(f.trigger);
    hover(f.trigger);
    await settle();
    expect(f.fetchIndex).toHaveBeenCalledTimes(1);
    expect(f.open).toBe(false);
    await vi.waitFor(() => expect(f.present).toBe(false));
    expect(f.loadRuntime).not.toHaveBeenCalled();
    click(f.trigger);
    await settle();
    expect(f.fetchIndex).toHaveBeenCalledTimes(1);
    release();
    await vi.waitFor(() => expect(f.configure).toHaveBeenCalledTimes(1));
    expect(f.loadRuntime).toHaveBeenCalledTimes(1);
    // The public Dialog materializes in its own lazy scope, independently of
    // the backend's readiness.  Observe the Dialog's own open state.
    await vi.waitFor(() => expect(f.open).toBe(true));
    expect(f.present).toBe(true);
  });
  it('keeps failed intent silent, permits explicit retry, and reuses one prepared backend', async () => {
    const f = await mount('shadcn', false);
    hover(f.trigger);
    await settle();
    expect(f.fetchIndex).toHaveBeenCalledTimes(1);
    expect(f.open).toBe(false);
    await vi.waitFor(() => expect(f.present).toBe(false));
    expect(f.retry).toBeUndefined();
    f.setProbe(true);
    click(f.trigger);
    await vi.waitFor(() => expect(f.configure).toHaveBeenCalledTimes(1));
    expect(f.fetchIndex).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(f.open).toBe(true));
    expect(f.present).toBe(true);
    click(f.close);
    await settle();
    click(f.trigger);
    await settle();
    expect(f.fetchIndex).toHaveBeenCalledTimes(2);
  });
  it('public leave/reenter starts one new preparation after a silent failure', async () => {
    const f = await mount('shadcn', false);
    hover(f.trigger);
    await settle();
    expect(f.fetchIndex).toHaveBeenCalledTimes(1);
    f.setProbe(true);
    f.trigger.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    hover(f.trigger);
    await vi.waitFor(() => expect(f.configure).toHaveBeenCalledTimes(1));
    expect(f.fetchIndex).toHaveBeenCalledTimes(2);
    expect(f.open).toBe(false);
    await vi.waitFor(() => expect(f.present).toBe(false));
  });
  it('close/reopen during pending preparation only publishes to the newest open session', async () => {
    const f = await mount('shadcn');
    const release = f.holdProbe();
    click(f.trigger);
    // The Dialog materializes lazily on first open; the Close button only
    // exists once the Dialog has been presented.  Observe the Dialog's own
    // open state and the Close button's presence before clicking it.
    await vi.waitFor(() => expect(f.open).toBe(true));
    await vi.waitFor(() => expect(f.close).toBeDefined());
    click(f.close);
    await vi.waitFor(() => expect(f.open).toBe(false));
    await vi.waitFor(() => expect(f.present).toBe(false));
    click(f.trigger);
    await settle();
    release();
    await vi.waitFor(() => expect(f.configure).toHaveBeenCalledTimes(1));
    // The public Dialog materializes in its own lazy scope, independently of
    // the backend's readiness.  Observe the Dialog's own open state.
    await vi.waitFor(() => expect(f.open).toBe(true));
    expect(f.present).toBe(true);
    expect(f.fetchIndex).toHaveBeenCalledTimes(1);
    expect(f.input).toBe(document.activeElement);
  });
  for (const action of ['close', 'disconnect', 'route'] as const) {
    it(`${action} suppresses late module rejection and retired gestures`, async () => {
      const f = await mount('shadcn');
      let reject!: (error: Error) => void;
      f.loadRuntime.mockImplementationOnce(
        () =>
          new Promise((_resolve, fail) => {
            reject = fail;
          })
      );
      click(f.trigger);
      await vi.waitFor(() => expect(f.loadRuntime).toHaveBeenCalledTimes(1));
      const oldTrigger = f.trigger;
      if (action === 'close') {
        // Dialog materialization completes independently of backend loading.
        await vi.waitFor(() => expect(f.open).toBe(true));
        await vi.waitFor(() => expect(f.close).toBeDefined());
        click(f.close);
      } else if (action === 'route') document.dispatchEvent(new Event('astro:before-swap'));
      else f.dispose();
      if (action === 'route') expect(f.docs.destroy).toHaveBeenCalledTimes(1);
      await settle();
      reject(new Error('late offline'));
      await settle();
      expect(f.open).toBe(false);
      await vi.waitFor(() => expect(f.present).toBe(false));
      if (action !== 'close') {
        click(oldTrigger);
        shortcut();
        await settle();
        expect(f.open).toBe(false);
        await vi.waitFor(() => expect(f.present).toBe(false));
      }
      expect(f.root.dataset.searchCompositionError).toBeUndefined();
    });
  }
  it('keeps pending intent across host replacement while retired triggers cannot activate', async () => {
    const f = await mount('shadcn');
    const oldTrigger = f.trigger;
    const release = f.holdProbe();
    hover(oldTrigger);
    await settle();
    await f.runtime('react');
    click(oldTrigger);
    release();
    await settle();
    expect(f.open).toBe(false);
    await vi.waitFor(() => expect(f.present).toBe(false));
    expect(f.loadRuntime).toHaveBeenCalledTimes(1);
    click(f.trigger);
    await vi.waitFor(() => expect(f.open).toBe(true));
    expect(f.fetchIndex).toHaveBeenCalledTimes(1);
  });
  it('reconnected owner rejects the old import completion and reinitializes only on new intent', async () => {
    const f = await mount('shadcn');
    let resolve!: (value: Awaited<ReturnType<typeof f.loadRuntime>>) => void;
    f.loadRuntime.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    hover(f.trigger);
    await vi.waitFor(() => expect(f.loadRuntime).toHaveBeenCalledTimes(1));
    f.dispose();
    await f.docs.destroy();
    f.initialize();
    await f.docs.ready;
    resolve({ options: f.configure, search: f.search });
    await settle();
    expect(f.open).toBe(false);
    await vi.waitFor(() => expect(f.present).toBe(false));
    shortcut();
    await vi.waitFor(() => expect(f.open).toBe(true));
    expect(f.fetchIndex).toHaveBeenCalledTimes(2);
  });
  it('aborts the outstanding HEAD on disposal before late completion and removes resource intent subscriptions', async () => {
    const f = await mount('shadcn');
    const release = f.holdProbe();
    const trigger = f.trigger;
    hover(trigger);
    await settle();
    expect(f.fetchIndex).toHaveBeenCalledTimes(1);
    const init = f.fetchIndex.mock.calls[0]?.[1];
    expect(init?.signal?.aborted).toBe(false);
    f.dispose();
    await f.docs.destroy();
    expect(init?.signal?.aborted).toBe(true);
    release();
    hover(trigger);
    await settle();
    expect(f.loadRuntime).not.toHaveBeenCalled();
    expect(f.open).toBe(false);
    await vi.waitFor(() => expect(f.present).toBe(false));
    expect(f.fetchIndex).toHaveBeenCalledTimes(1);
  });
  it('retains the 5000ms import timeout, recovers on intent, and ignores a late timed-out module', async () => {
    const f = await mount('shadcn');
    let resolve!: (value: Awaited<ReturnType<typeof f.loadRuntime>>) => void;
    f.loadRuntime.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    // Install the clock after framework mounting but before the bounded import attempt.
    vi.useFakeTimers();
    try {
      hover(f.trigger);
      await settle();
      await vi.advanceTimersByTimeAsync(5001);
      expect(f.open).toBe(false);
      await vi.waitFor(() => expect(f.present).toBe(false));
      expect(f.retry).toBeUndefined();
      click(f.trigger);
      await settle();
      await vi.advanceTimersByTimeAsync(1);
      resolve({ options: f.configure, search: f.search });
      await settle();
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(f.open).toBe(true));
    expect(f.configure).toHaveBeenCalledTimes(1);
  });
});
it('retains the Bootstrap documentation family through opener, lazy Dialog and runtime replacement', async () => {
  const f = await mount('duostrap', true, true);
  expect(f.root.dataset.searchFamily).toBe('duostrap');
  expect(f.trigger.dataset.siteControlFamily).toBe('duostrap');
  expect(f.trigger).toBeInstanceOf(DuostrapButton);
  expect(styleTokens(f.trigger).join(' ')).toContain('linear-gradient(#fff,#e6e6e6)');
  f.trigger.focus();
  click(f.trigger);
  await vi.waitFor(() => expect(f.open).toBe(true));
  await vi.waitFor(() => expect(f.input).toBeDefined());
  await vi.waitFor(() => expect(document.activeElement).toBe(f.input));
  for (const runtime of ['react', 'vue', 'vue2', 'wc']) {
    await f.runtime(runtime);
    // A committed generation can still be presenting its Dialog content.
    // Observe its real focus entry before the next switch or synthetic close;
    // dispatchEvent does not supply a pointer click's native focus transition.
    await vi.waitFor(() =>
      expect(document.activeElement, `query focus after switching to ${runtime}`).toBe(f.input)
    );
    expect(f.root.dataset.searchFamily).toBe('duostrap');
    expect(f.trigger.dataset.siteControlFamily).toBe('duostrap');
    const scopes = [...(runtimeScopes.roots.get(f.root) ?? [])].filter(
      (scope) => scope.controller.getSnapshot().phase !== 'destroyed'
    );
    expect(scopes.map((scope) => scope.kind).sort()).toEqual(['command', 'dialog']);
    for (const scope of scopes) {
      expect(scope.controller.getSnapshot().selection.projectionFamilyId).toBe('duostrap');
      expect(
        scope.materializations.every(
          (request) => request.selection.projectionFamilyId === 'duostrap'
        )
      ).toBe(true);
    }
  }
  click(f.close);
  await vi.waitFor(() => expect(f.present).toBe(false));
  expect(document.activeElement).toBe(f.trigger);
});

it('uses declared Bootstrap action paint through failed preparation, retry and another result page', async () => {
  const f = await mount('duostrap', false, true);
  click(f.trigger);
  await vi.waitFor(() => expect(f.retry).toBeDefined());
  const assertAction = () => {
    const action = f.retry!;
    expect(action).toBeInstanceOf(DuostrapButton);
    expect((action as DuostrapButton).variant).toBe('default');
    expect(styleTokens(action).join(' ')).toContain('linear-gradient(#fff,#e6e6e6)');
  };
  assertAction();
  f.setProbe(true);
  const release = f.holdProbe();
  click(f.retry!);
  await vi.waitFor(() => expect(f.retry!.getAttribute('aria-disabled')).toBe('true'));
  expect((f.retry as DuostrapButton).variant).toBe('default');
  release();
  await vi.waitFor(() => expect(f.retry).toBeUndefined());
  await vi.waitFor(() => expect(f.input).toBeDefined());
  f.search.mockImplementation(async (query: string) => ({
    results: Array.from({ length: 23 }, (_, index) => ({
      id: `${query}-${index}`,
      data: async () => ({
        url: `/docs/${query}/${index}`,
        meta: { title: `Result ${query} ${index}` },
      }),
    })),
  }));
  type(f.input!, 'Bootstrap');
  await vi.waitFor(() => expect(f.ref('results')?.textContent).toContain('Result Bootstrap 19'));
  await vi.waitFor(() => expect(f.retry?.textContent).toBe('More'));
  assertAction();
  click(f.retry!);
  await vi.waitFor(() => expect(f.ref('results')?.textContent).toContain('Result Bootstrap 22'));
  await vi.waitFor(() => expect(f.retry).toBeUndefined());
  expect(f.root.dataset.searchFamily).toBe('duostrap');
  click(f.close);
  await vi.waitFor(() => expect(f.present).toBe(false));
});

for (const family of ['shadcn', 'brutalist'] as const) {
  describe(`actual ${family} public Search gestures`, () => {
    it('opens once from the descendant and ignores a later native echo of the outward callback', async () => {
      const f = await mount(family);
      const trigger = f.trigger;
      expect(trigger).toBeInstanceOf(family === 'shadcn' ? ShadcnButton : BrutalistButton);
      // The opener holds focus before the Dialog opens.  A synthetic click does
      // not move focus, so without this the Dialog has no opener to restore
      // focus to on dismissal and the return-to-opener contract is unproven.
      trigger.focus();
      expect(document.activeElement).toBe(trigger);
      trigger.dispatchEvent(new CustomEvent('click', { bubbles: true }));
      await vi.waitFor(() => expect(f.open).toBe(true));
      expect(f.present).toBe(true);
      click(trigger);
      await settle();
      expect(f.open).toBe(true);
      expect(f.present).toBe(true);
      expect(f.fetchIndex).toHaveBeenCalledTimes(1);
      expect(f.loadRuntime).toHaveBeenCalledTimes(1);
      expect(f.input).toBe(document.activeElement);
      click(f.close);
      await settle();
      expect(f.open).toBe(false);
      await vi.waitFor(() => expect(f.present).toBe(false));
      expect(document.activeElement).toBe(f.trigger);
    });
    it('retains query on Enter/Space reopen and does not execute a result from the opening key', async () => {
      const f = await mount(family);
      click(f.trigger);
      await vi.waitFor(() => expect(f.open).toBe(true));
      await vi.waitFor(() => expect(f.input).toBeDefined());
      type(f.input!, 'Button');
      await vi.waitFor(() => expect(f.ref('results')?.textContent).toContain('Result Button'));
      for (const key of ['Enter', ' ']) {
        click(f.close);
        await settle();
        f.trigger.focus();
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        f.trigger.dispatchEvent(event);
        f.trigger.dispatchEvent(
          new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true })
        );
        await vi.waitFor(() => expect(f.open).toBe(true));
        expect(f.input?.value).toBe('Button');
        expect(f.input).toBe(document.activeElement);
        // Search remains open: the opener's key cannot select an existing result.
        expect(f.open).toBe(true);
        expect(f.present).toBe(true);
      }
    });
    it('preserves shortcut toggles and ignores composed/modified/prevented shortcuts', async () => {
      const f = await mount(family);
      for (const init of [{ altKey: true }, { isComposing: true }]) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, ...init }));
        await settle();
        expect(f.open).toBe(false);
        await vi.waitFor(() => expect(f.present).toBe(false));
      }
      const prevented = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true });
      prevented.preventDefault();
      window.dispatchEvent(prevented);
      await settle();
      expect(f.open).toBe(false);
      await vi.waitFor(() => expect(f.present).toBe(false));
      for (const meta of [false, true]) {
        shortcut(meta);
        await vi.waitFor(() => expect(f.open).toBe(true));
        shortcut(meta);
        await vi.waitFor(() => expect(f.open).toBe(false));
      }
      f.dispose();
      shortcut();
      await settle();
      expect(f.open).toBe(false);
      await vi.waitFor(() => expect(f.present).toBe(false));
    });
    it('keeps retry disabled/presentation during host replacement and closes before late recovery', async () => {
      const f = await mount(family, false);
      click(f.trigger);
      await vi.waitFor(() => expect(f.retry).toBeDefined());
      expect(f.retry).toBe(document.activeElement);
      const variant = family === 'brutalist' ? 'bg-secondary-background' : 'bg-secondary';
      expect(f.retry).toBeInstanceOf(family === 'shadcn' ? ShadcnButton : BrutalistButton);
      expect(styleTokens(f.retry).includes(variant)).toBe(true);
      f.setProbe(true);
      const release = f.holdProbe();
      click(f.retry!);
      await vi.waitFor(() => expect(f.retry?.getAttribute('aria-disabled')).toBe('true'));
      await f.runtime('vue');
      // The parent generation has committed; its real dynamic action subtree
      // has a separate asynchronous children commit. Await that public ref,
      // then keep the original disabled/paint and late-recovery assertions.
      await vi.waitFor(() => expect(f.retry?.getAttribute('aria-disabled')).toBe('true'));
      expect(f.retry!.getAttribute('data-pui-style')).toContain(variant);
      click(f.close);
      await settle();
      release();
      await settle();
      expect(f.open).toBe(false);
      await vi.waitFor(() => expect(f.present).toBe(false));
      click(f.trigger);
      await vi.waitFor(() => expect(f.open).toBe(true));
      await vi.waitFor(() => expect(f.retry).toBeUndefined());
      expect(f.input).toBe(document.activeElement);
    });
    for (const runtime of ['react', 'vue', 'vue2', 'wc']) {
      it(`${runtime} consumes public focus/hover intent, retires old views and preserves session on repeated initialization`, async () => {
        const f = await mount(family);
        const oldTrigger = f.trigger;
        if (runtime !== 'wc') await f.runtime(runtime);
        if (oldTrigger !== f.trigger) {
          hover(oldTrigger);
          await settle();
          expect(f.fetchIndex).not.toHaveBeenCalled();
        }
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        f.trigger.focus();
        await vi.waitFor(() => expect(f.loadRuntime).toHaveBeenCalledTimes(1));
        expect(f.open).toBe(false);
        await vi.waitFor(() => expect(f.present).toBe(false));
        click(f.trigger);
        await vi.waitFor(() => expect(f.open).toBe(true));
        await vi.waitFor(() => expect(f.input).toBeDefined());
        type(f.input!, 'Retained');
        await vi.waitFor(() => expect(f.ref('results')?.textContent).toContain('Result Retained'));
        const oldInput = f.input;
        const oldClose = f.close;
        f.initialize();
        f.initialize();
        await f.docs.refresh();
        await settle();
        await vi.waitFor(() => expect(f.input?.value).toBe('Retained'));
        expect(f.open).toBe(true);
        expect(f.present).toBe(true);
        expect(f.fetchIndex).toHaveBeenCalledTimes(1);
        if (oldInput !== f.input) {
          expect(oldInput?.isConnected).toBe(false);
          type(oldInput!, 'retired');
          click(oldClose);
          await settle();
          expect(f.input?.value).toBe('Retained');
          expect(f.open).toBe(true);
          expect(f.present).toBe(true);
        }
        click(f.close);
        await settle();
        expect(f.open).toBe(false);
        await vi.waitFor(() => expect(f.present).toBe(false));
      });
    }
  });
}
for (const stage of ['import', 'configure'] as const) {
  it(`keeps ${stage} failure silent on intent and recovers on explicit open`, async () => {
    const f = await mount('shadcn');
    (stage === 'import' ? f.loadRuntime : f.configure).mockRejectedValueOnce(new Error('offline'));
    hover(f.trigger);
    await settle();
    expect(f.open).toBe(false);
    await vi.waitFor(() => expect(f.present).toBe(false));
    expect(f.retry).toBeUndefined();
    click(f.trigger);
    await vi.waitFor(() => expect(f.open).toBe(true));
    await vi.waitFor(() => expect(f.retry).toBeUndefined());
    expect(f.fetchIndex).toHaveBeenCalledTimes(2);
  });
}
for (const userAgent of [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
  'Mozilla/5.0 (X11; Linux x86_64)',
]) {
  it(`retains the server/public command dual-platform shortcut: ${userAgent}`, async () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    const f = await mount('shadcn');
    expect(f.trigger.querySelector('.site-search-shortcut')?.textContent?.trim()).toBe(
      siteSearchShortcutLabel('Ctrl')
    );
    expect(siteSearchShortcutLabel('Ctrl')).toBe('⌘ / Ctrl K');
    expect(source).toContain("siteSearchShortcutLabel(Astro.locals.t('search.ctrlKey'))");
  });
}

// Keep the previous cross-runtime Close focus guarantee as an executable gate.
// #908 records the unresolved public initial-entry policy; do not skip or soften it.
for (const family of ['shadcn', 'brutalist'] as const) {
  for (const runtime of ['react', 'vue', 'vue2', 'wc']) {
    it(`${family}/${runtime} retains Close focus through the actual generation transaction`, async () => {
      const f = await mount(family);
      if (runtime === 'wc') await f.runtime('react');
      click(f.trigger);
      await vi.waitFor(() => expect(f.open).toBe(true));
      const oldClose = f.close;
      oldClose.focus();
      await vi.waitFor(() => expect(document.activeElement).toBe(oldClose));
      await f.runtime(runtime);
      expect(f.close).not.toBe(oldClose);
      await vi.waitFor(() => expect(oldClose.isConnected).toBe(false));
      await vi.waitFor(() => expect(document.activeElement).toBe(f.close));
      // Later editing intent remains authoritative; stale command focus must not win.
      const currentInput = f.input;
      if (!currentInput) throw new Error('Expected current Search input');
      currentInput.focus();
      await settle();
      expect(document.activeElement).toBe(f.input);
      expect(f.open).toBe(true);
      expect(f.present).toBe(true);
    });
    it(`${family}/${runtime} auto-enters the query when the runtime switched while closed`, async () => {
      // A runtime switch made while the Dialog is closed must not change the
      // next fresh open's entry behaviour: the Dialog still auto-enters the
      // query when the user opens it.
      const f = await mount(family);
      if (runtime === 'wc') await f.runtime('react');
      click(f.trigger);
      await vi.waitFor(() => expect(f.open).toBe(true));
      click(f.close);
      await vi.waitFor(() => expect(f.open).toBe(false));
      await vi.waitFor(() => expect(f.present).toBe(false));
      await f.runtime(runtime);
      click(f.trigger);
      await vi.waitFor(() => expect(f.open).toBe(true));
      await vi.waitFor(() => expect(f.input).toBeDefined());
      await vi.waitFor(() => expect(document.activeElement).toBe(f.input));
    });
    it(`${family}/${runtime} auto-enters the query on a fresh open after a runtime switch`, async () => {
      // The runtime switch preserves the focused control for the generation it
      // replaces.  It must not permanently opt that generation out of the
      // Dialog's own entry policy: closing and reopening the same generation
      // is a fresh open and must auto-enter the query again.
      const f = await mount(family);
      if (runtime === 'wc') await f.runtime('react');
      click(f.trigger);
      await vi.waitFor(() => expect(f.open).toBe(true));
      const oldClose = f.close;
      oldClose.focus();
      await vi.waitFor(() => expect(document.activeElement).toBe(oldClose));
      await f.runtime(runtime);
      await vi.waitFor(() => expect(document.activeElement).toBe(f.close));
      // Close and reopen the same (swapped) generation.
      click(f.close);
      await vi.waitFor(() => expect(f.open).toBe(false));
      await vi.waitFor(() => expect(f.present).toBe(false));
      click(f.trigger);
      await vi.waitFor(() => expect(f.open).toBe(true));
      await vi.waitFor(() => expect(f.input).toBeDefined());
      await vi.waitFor(() => expect(document.activeElement).toBe(f.input));
    });
  }
}

describe('Search trigger label never duplicates across themes and locales', () => {
  for (const family of ['shadcn', 'brutalist', 'duostrap'] as const) {
    for (const [locale, label, ctrl] of [
      ['zh-cn', '搜索', 'Ctrl'],
      ['en', 'Search', 'Ctrl'],
    ] as const) {
      it(`${family}/${locale}: renders one visible label span alongside sr-only and shortcut`, async () => {
        const f = await mount(family, true, true);
        f.root.dataset.openLabel = label;
        f.root.dataset.ctrlLabel = ctrl;
        await f.runtime('react');
        await f.runtime('wc');
        const trigger = f.trigger;
        const srOnly = trigger.querySelectorAll('.sr-only');
        const visibleLabels = trigger.querySelectorAll('.site-search-label');
        const shortcuts = trigger.querySelectorAll('.site-search-shortcut');
        expect(srOnly).toHaveLength(1);
        expect(srOnly[0]!.tagName).toBe('SPAN');
        expect(srOnly[0]!.textContent?.trim()).toBe(label);
        expect(visibleLabels).toHaveLength(1);
        expect(visibleLabels[0]!.tagName).toBe('SPAN');
        expect(visibleLabels[0]!.textContent?.trim()).toBe(label);
        expect(visibleLabels[0]!.getAttribute('aria-hidden')).toBe('true');
        expect(shortcuts).toHaveLength(1);
        expect(shortcuts[0]!.textContent?.trim()).toContain(ctrl);
        // No direct <div> child can collide with any legacy display:contents rule.
        expect([...trigger.children].some((child) => child.tagName === 'DIV')).toBe(false);
      });
    }
  }
});
