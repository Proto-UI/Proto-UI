import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREFERRED_ADAPTER_EVENT } from './adapter-preference';
import { loadPrototypes } from './PrototypePreviewer/prototype-modules';
import { findRegisteredPrototype, getPrototype } from './PrototypePreviewer/registry';
import type { ProjectionMaterializerOptions } from './PrototypePreviewer/projection-materializer';
const faults = vi.hoisted(() => ({ materialize: vi.fn(), theme: vi.fn() }));
vi.mock('./PrototypePreviewer/projection-materializer', () => ({
  materializeProjectionCandidate: faults.materialize,
}));
import { initDocumentationSearchCommands, searchCommandParticipant } from './site-search-commands';
const handles: Array<ReturnType<typeof initDocumentationSearchCommands>> = [];
const owners: Array<ReturnType<typeof searchCommandParticipant>> = [];
const made: Array<ReturnType<typeof candidate>> = [];
const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
function candidate(): {
  host: HTMLElement;
  scope: HTMLElement;
  activate: ReturnType<typeof vi.fn>;
  setLocked: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  setThemeSurfaceStyle: ReturnType<typeof vi.fn>;
} {
  const value = {
    host: document.createElement('div'),
    scope: document.createElement('div'),
    activate: vi.fn(),
    setLocked: vi.fn(),
    dispose: vi.fn(),
    setThemeSurfaceStyle: vi.fn(),
  };
  made.push(value);
  return value;
}
function mount(family: 'shadcn' | 'brutalist' | 'duostrap' = 'shadcn', inHeader = false) {
  document.body.innerHTML =
    '<site-search data-search-initial-family="shadcn"><div data-search-command-mount="open"></div><dialog><div data-search-command-mount="close"></div><div data-search-command-mount="retry"></div></dialog></site-search>';
  const root = document.querySelector<HTMLElement>('site-search')!;
  root.dataset.searchInitialFamily = family;
  if (inHeader) {
    const header = document.createElement('header');
    header.dataset.siteHeader = '';
    root.replaceWith(header);
    header.append(root);
  }
  const owner = searchCommandParticipant(root);
  owners.push(owner);
  owner.bind({ open() {}, close() {}, retry() {} });
  const handle = initDocumentationSearchCommands(owner);
  handles.push(handle);
  return { root, owner, handle };
}
beforeEach(() => {
  faults.theme.mockReset();
  faults.materialize
    .mockReset()
    .mockImplementation(async (_request, options: ProjectionMaterializerOptions) => {
      if (options.themeSource?.isCurrent()) faults.theme(options.themeSource);
      return candidate();
    });
  localStorage.clear();
  made.length = 0;
});
afterEach(async () => {
  for (const handle of handles.splice(0)) await handle.destroy();
  for (const owner of owners.splice(0)) owner.dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('Search projection failure and lifetime boundaries (materializer fault doubles)', () => {
  it('cleans two successful siblings after one initial failure and retries with a fresh owner namespace', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    faults.materialize.mockRejectedValueOnce(new Error('unavailable initial runtime'));
    const { root, owner, handle } = mount();
    await handle.ready;
    expect(root.dataset.searchView).toBe('unavailable');
    expect(made).toHaveLength(2);
    for (const item of made) {
      expect(item.activate).not.toHaveBeenCalled();
      expect(item.dispose).toHaveBeenCalledOnce();
    }
    const firstOwner = faults.materialize.mock.calls[0]![1].ownerId;
    expect(searchCommandParticipant(root)).toBe(owner);
    await handle.refresh();
    expect(root.dataset.searchView).toBe('ready');
    expect(faults.materialize.mock.calls[3]![1].ownerId).not.toBe(firstOwner);
    expect(error).toHaveBeenCalledTimes(1);
  });
  it('treats materializer theme failure as a failed whole generation and disposes prepared siblings', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Theme initialization belongs to the candidate's materializer lease.
    // The real owner-token rejection/recovery is covered by theme-lease.test.
    faults.theme.mockImplementationOnce(() => {
      throw new Error('theme failed');
    });
    const { root, handle } = mount();
    await handle.ready;
    expect(root.dataset.searchView).toBe('unavailable');
    expect(faults.theme).toHaveBeenCalledWith(
      expect.objectContaining({ scope: root, family: 'shadcn' })
    );
    expect(made).toHaveLength(2);
    for (const item of made) {
      expect(item.activate).not.toHaveBeenCalled();
      expect(item.dispose).toHaveBeenCalledOnce();
    }
  });
  it('reports a deferred dialog materialization failure instead of swallowing it', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    document.body.innerHTML =
      '<site-search data-search-composition="command-dialog" data-search-initial-family="shadcn"><div data-search-command-mount="open"></div><div data-search-dialog-mount></div></site-search>';
    const root = document.querySelector<HTMLElement>('site-search')!;
    root.dataset.searchCopy = JSON.stringify(
      Object.fromEntries(
        [
          'count',
          'title',
          'description',
          'placeholder',
          'hint',
          'loading',
          'empty',
          'error',
          'retry',
          'more',
          'close',
        ].map((key) => [key, key])
      )
    );
    root.dataset.pagefindBundle = '/pagefind/';
    const owner = searchCommandParticipant(root);
    owners.push(owner);
    const handle = initDocumentationSearchCommands(owner);
    handles.push(handle);
    await handle.ready;
    expect(root.dataset.searchView).toBe('ready');
    faults.materialize.mockImplementation(async (_request, options) => {
      if (options.ownerId.includes('-dialog')) throw new Error('dialog unavailable');
      return candidate();
    });
    owner.toggle();
    await settle();
    expect(root.dataset.searchView).toBe('unavailable');
    expect(errors).toHaveBeenCalledWith(
      '[SiteSearch] Search command projection failed.',
      expect.objectContaining({ message: 'dialog unavailable' })
    );
  });
  it('revokes a pending generation on dispose, waits for its cleanup and ignores later preference changes', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    faults.materialize.mockImplementation(async () => {
      await gate;
      return candidate();
    });
    const { root, owner, handle } = mount();
    const destruction = handle.destroy();
    owner.dispose();
    document.dispatchEvent(
      new CustomEvent(PREFERRED_ADAPTER_EVENT, { detail: { adapter: 'react' } })
    );
    expect(faults.materialize).toHaveBeenCalledTimes(3);
    release();
    await destruction;
    await handle.ready;
    await settle();
    expect(root.dataset.searchView).not.toBe('ready');
    for (const item of made) {
      expect(item.activate).not.toHaveBeenCalled();
      expect(item.dispose).toHaveBeenCalledOnce();
    }
  });
  it('refuses a second independent scope for homepage Search', () => {
    const root = document.createElement('header');
    root.dataset.homepageRuntime = '';
    root.innerHTML =
      '<site-search><div data-search-command-mount="open"></div><div data-search-command-mount="close"></div><div data-search-command-mount="retry"></div></site-search>';
    document.body.append(root);
    const owner = searchCommandParticipant(root.querySelector('site-search')!);
    owners.push(owner);
    expect(owner.dispose).toBeTypeOf('function');
    expect(() => initDocumentationSearchCommands(owner)).toThrow('page transaction');
  });

  it('captures pendingDialogFocus when focus is on a nested input inside [data-demo-ref="query"]', async () => {
    document.body.innerHTML =
      '<site-search data-search-composition="command-dialog" data-search-initial-family="shadcn"><div data-search-command-mount="open"></div><div data-search-dialog-mount></div></site-search>';
    const root = document.querySelector<HTMLElement>('site-search')!;
    root.dataset.searchCopy = JSON.stringify(
      Object.fromEntries(
        [
          'count',
          'title',
          'description',
          'placeholder',
          'hint',
          'loading',
          'empty',
          'error',
          'retry',
          'more',
          'close',
        ].map((key) => [key, key])
      )
    );
    root.dataset.pagefindBundle = '/pagefind/';

    const owner = searchCommandParticipant(root);
    owners.push(owner);
    const takenFocus: Array<
      ReturnType<NonNullable<Parameters<typeof owner.materializeDialog>[2]>['takeFocusRestore']>
    > = [];
    const originalMaterializeDialog = owner.materializeDialog.bind(owner);
    vi.spyOn(owner, 'materializeDialog').mockImplementation(async (request, namespace, options) => {
      const prepared = await originalMaterializeDialog(request, namespace, options);
      if (request.generation > 1 && options?.takeFocusRestore) {
        takenFocus.push(options.takeFocusRestore());
      }
      return prepared;
    });

    const handle = initDocumentationSearchCommands(owner);
    handles.push(handle);
    await handle.ready;

    owner.open();
    await settle();

    const dialogMount = root.querySelector<HTMLElement>('[data-search-dialog-mount]')!;
    const projectionOwner = dialogMount.dataset.projectionOwner!;
    expect(projectionOwner).toBeTruthy();

    // Simulate WC CommandInput where [data-demo-ref="query"] wraps an inner <input>.
    const wrapper = document.createElement('div');
    wrapper.dataset.demoRef = 'query';
    wrapper.dataset.projectionOwner = projectionOwner;
    const innerInput = document.createElement('input');
    wrapper.append(innerInput);
    dialogMount.append(wrapper);
    innerInput.focus();
    expect(document.activeElement).toBe(innerInput);

    document.dispatchEvent(
      new CustomEvent(PREFERRED_ADAPTER_EVENT, { detail: { adapter: 'react' } })
    );
    await settle();

    expect(takenFocus).toHaveLength(1);
    expect(takenFocus[0]).toEqual(
      expect.objectContaining({
        ref: 'query',
        origin: innerInput,
      })
    );
  });
});

it('keeps Search glyph sources available on demand for Adapter consumers', async () => {
  const ids = ['lucide-search-icon', 'lucide-x-icon', 'lucide-arrow-right-icon'];
  for (const id of ids) expect(findRegisteredPrototype(id)).toBeUndefined();
  await loadPrototypes(ids);
  for (const id of ids) expect(getPrototype(id).name).toBe(id);
  expect(faults.materialize).not.toHaveBeenCalled();
});

it('passes only declared Bootstrap Button enums to header and legacy Search commands', async () => {
  for (const inHeader of [false, true]) {
    faults.materialize.mockClear();
    const { handle } = mount('duostrap', inHeader);
    await handle.ready;
    const props = faults.materialize.mock.calls.map(
      ([, options]) => options.content.demo.root.props
    );
    expect(props).toEqual([
      {
        variant: 'default',
        size: 'default',
        ...(inHeader ? { colorContext: 'default' } : {}),
        disabled: false,
      },
      { variant: 'default', size: 'small', disabled: false },
      { variant: 'default', size: 'small', disabled: false },
    ]);
    await handle.destroy();
  }
});

it.each(['shadcn', 'brutalist'] as const)(
  'keeps %s Header open recipe separate from non-Header and dialog commands',
  async (family) => {
    for (const inHeader of [false, true]) {
      faults.materialize.mockClear();
      const { handle } = mount(family, inHeader);
      await handle.ready;
      const props = faults.materialize.mock.calls.map(
        ([, options]) => options.content.demo.root.props
      );
      expect(props).toEqual([
        family === 'brutalist'
          ? { variant: 'surface', size: 'default', disabled: false }
          : inHeader
            ? { styleProfile: 'luma', variant: 'secondary', size: 'default', disabled: false }
            : { variant: 'ghost', size: 'default', disabled: false },
        { variant: family === 'brutalist' ? 'surface' : 'ghost', size: 'sm', disabled: false },
        { variant: family === 'brutalist' ? 'surface' : 'secondary', size: 'sm', disabled: false },
      ]);
      const styles = faults.materialize.mock.calls.map(
        ([, options]) => options.content.demo.root.surfaceStyle
      );
      if (inHeader)
        expect(styles[0].transitionProperty).toBe(
          'color, background-color, border-color, outline-color, box-shadow, opacity, transform, translate, scale'
        );
      else expect(styles[0]).not.toHaveProperty('transitionProperty');
      for (const style of styles.slice(1)) expect(style).not.toHaveProperty('transitionProperty');
      await handle.destroy();
    }
  }
);
