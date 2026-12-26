import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrutalistTabsRoot } from '../generated/compiled/wc/brutalist-tabs-root';
import { BrutalistTabsList } from '../generated/compiled/wc/brutalist-tabs-list';
import { BrutalistTabsTrigger } from '../generated/compiled/wc/brutalist-tabs-trigger';
import { BrutalistTabsContent } from 'virtual:proto-ui/wc/brutalist-tabs-content';
import {
  enhanceCodeExampleTabs,
  revealCodeExampleTab,
  type TabProjection,
} from './code-example-tabs';

const projections: TabProjection[] = [];
afterEach(() => {
  for (const projection of projections.splice(0).reverse()) projection.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function fixture(prefix = '', options: { host?: boolean } = {}) {
  const root = document.createElement('section');
  root.dataset.codeExample = '';
  root.innerHTML = `
    <div data-code-toolbar><div role="tablist" aria-label="Host"${options.host === false ? '' : ' data-code-host-tabs'}>
      <button id="${prefix}a" role="tab" aria-selected="true">React</button>
      <button id="${prefix}b" role="tab" aria-selected="false">Web Components</button>
    </div></div>
    <section role="tabpanel" aria-labelledby="${prefix}a"><pre>exact react source</pre></section>
    <section role="tabpanel" aria-labelledby="${prefix}b" hidden><pre>exact wc source</pre></section>`;
  document.body.append(root);
  const list = root.querySelector<HTMLElement>('[role="tablist"]')!;
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
  const panels = [...root.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
  return { root, list, tabs, panels };
}

function frameClock() {
  let nextId = 0;
  const pending = new Map<number, FrameRequestCallback>();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    const id = ++nextId;
    pending.set(id, callback);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    pending.delete(id);
  });
  return {
    pending,
    frame() {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback(performance.now());
    },
  };
}

function nativeGeometry(root: HTMLElement, observeRead = () => {}) {
  const viewport = root.querySelector<HTMLElement>('[data-code-example-tablist]')!;
  const triggers = [...root.querySelectorAll<HTMLElement>('[data-code-example-projected-tab]')];
  const viewportRead = vi.spyOn(viewport, 'getBoundingClientRect').mockImplementation(() => {
    observeRead();
    return new DOMRect(10, 20, 100, 44);
  });
  const targetReads = triggers.map((trigger, index) =>
    vi
      .spyOn(trigger, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(10 + index * 200, 20, 100, 44))
  );
  viewport.scrollTop = 29;
  return { viewport, triggers, viewportRead, targetReads };
}

describe('CodeExample family Tabs enhancement', () => {
  it('uses unified underline (variant=line) Tabs prototype styling, retains source nodes, and restores native owners on cleanup', async () => {
    const { root, list, tabs, panels } = fixture();
    const source = panels.map((panel) => panel.querySelector('pre'));
    const projection = enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} });
    projections.push(projection);
    await Promise.resolve();
    const projectedList = root.querySelector<HTMLElement>('[data-code-example-tablist="host"]')!;
    const triggers = [...root.querySelectorAll<HTMLElement>('[data-code-example-projected-tab]')];
    for (const trigger of triggers) {
      const panelId = trigger.getAttribute('aria-controls');
      expect(panelId).toBeTruthy();
      const content = document.getElementById(panelId!);
      expect(content?.getAttribute('role')).toBe('tabpanel');
      expect(content?.getAttribute('aria-labelledby')).toBe(trigger.id);
    }
    expect(root.querySelectorAll('[data-code-example-projected-tab]')).toHaveLength(2);
    expect(projectedList.getAttribute('data-pui-style')).toContain('bg-transparent');
    expect(projectedList.getAttribute('data-pui-style')).not.toContain('bg-muted');
    expect(projectedList.style.overflowX).toBe('auto');
    expect(projectedList.style.overflowY).toBe('hidden');
    expect(projectedList.style.height).toBe('auto');
    expect(projectedList.style.paddingBottom).toBe('0.5rem');
    expect(projectedList.style.minHeight).toBe('');
    expect(triggers[0]!.getAttribute('data-pui-style')).toContain('bg-transparent');
    const decoration = triggers[0]!.querySelector<HTMLElement>('[data-pui-owned-decoration]');
    expect(decoration).not.toBeNull();
    expect(decoration!.getAttribute('data-pui-style')).toContain('opacity-100');
    expect(triggers[0]!.style.minHeight).toBe('');
    expect(triggers[0]!.style.whiteSpace).toBe('nowrap');
    expect(list.parentElement!.hidden).toBe(true);
    expect(panels.map((panel) => panel.querySelector('pre'))).toEqual(source);
    expect(panels.every((panel) => panel.isConnected)).toBe(true);
    expect(panels.every((panel) => !panel.hasAttribute('role'))).toBe(true);
    projection.destroy();
    expect(root.querySelector('[data-code-example-tabs-projection]')).toBeNull();
    expect(list.parentElement!.hidden).toBe(false);
    expect(panels.map((panel) => panel.parentElement)).toEqual([root, root]);
    expect(panels.map((panel) => panel.getAttribute('aria-labelledby'))).toEqual(['a', 'b']);
  });

  it.each(['shadcn', 'brutalist', 'duostrap', 'liquid-glass'] as const)(
    'projects unified underline %s family Tabs with zero vertical scrollability matching PrototypePreviewer',
    async (family) => {
      const { root, list, tabs, panels } = fixture();
      root.dataset.projectionFamily = family;
      const projection = enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} });
      projections.push(projection);
      await Promise.resolve();
      const projected = root.querySelector<HTMLElement>('[data-code-example-tabs-projection]');
      expect(projected?.dataset.codeExampleTabsProjection).toBe(family);
      expect(projected?.tagName.toLowerCase()).toBe(`pui-code-example-${family}-tabs-root`);
      const projectedList = projected?.querySelector<HTMLElement>('[role="tablist"]');
      expect(projectedList?.tagName.toLowerCase()).toBe(`pui-code-example-${family}-tabs-list`);
      const style =
        family === 'shadcn'
          ? projectedList?.getAttribute('data-pui-style')
          : projectedList?.className;
      expect(style).toContain('bg-transparent');
      expect(projectedList?.style.overflowX).toBe('auto');
      expect(projectedList?.style.overflowY).toBe('hidden');
      const projectedTabs = projected?.querySelectorAll('[role="tab"]');
      expect(projectedTabs).toHaveLength(2);
    }
  );

  it('moves keyboard focus and selection through the compiled anatomy without recreating source panels', async () => {
    const { root, list, tabs, panels } = fixture();
    root.dataset.projectionFamily = 'brutalist';
    const sources = panels.map((panel) => panel.querySelector('pre'));
    const changes: number[] = [];
    tabs[0].setAttribute('aria-selected', 'false');
    tabs[1].setAttribute('aria-selected', 'true');
    panels[0].hidden = true;
    panels[1].hidden = false;
    const projection = enhanceCodeExampleTabs({
      list,
      tabs,
      panels,
      onSelect(index) {
        changes.push(index);
        panels.forEach((panel, i) => (panel.hidden = i !== index));
      },
    });
    projections.push(projection);
    const owner = root.querySelector<BrutalistTabsRoot>('[data-code-example-tabs-projection]')!;
    expect(owner).toBeInstanceOf(BrutalistTabsRoot);
    expect(owner.querySelector('[role="tablist"]')).toBeInstanceOf(BrutalistTabsList);
    const triggers = [...owner.querySelectorAll<BrutalistTabsTrigger>('[role="tab"]')];
    const contents = [...owner.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
    const expectSelected = (index: number) => {
      expect(owner.value).toBe(String(index));
      for (const [i, panel] of panels.entries()) {
        const trigger = triggers[i]!;
        const content = contents[i]!;
        expect(trigger).toBeInstanceOf(BrutalistTabsTrigger);
        expect(content.parentElement).toBeInstanceOf(BrutalistTabsContent);
        expect(trigger.getAttribute('aria-selected')).toBe(String(i === index));
        expect(trigger.getAttribute('aria-controls')).toBe(content.id);
        expect(content.getAttribute('aria-labelledby')).toBe(trigger.id);
        expect(content.hasAttribute('hidden')).toBe(i !== index);
        expect(content.contains(panel)).toBe(true);
        expect(panel.querySelector('pre')).toBe(sources[i]);
        expect(panel.isConnected).toBe(true);
      }
    };
    await vi.waitFor(() => expectSelected(1));
    triggers[1]!.focus({ preventScroll: true });
    triggers[1]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })
    );
    await vi.waitFor(() => expectSelected(0));
    expect(document.activeElement).toBe(triggers[0]);
    expect(changes).toEqual([0]);
    triggers[1]!.click();
    await vi.waitFor(() => expectSelected(1));
    expect(changes).toEqual([0, 1]);
    projection.destroy();
    expect(panels.map((panel) => panel.parentElement)).toEqual([root, root]);
    expect(panels.map((panel) => panel.querySelector('pre'))).toEqual(sources);
  });

  it('normalizes SSR label edges without changing source content', () => {
    const { root, list, tabs, panels } = fixture();
    tabs[0].textContent = '\n  React \n';
    tabs[1].textContent = ' Web Components ';
    const pre = panels[0].querySelector('pre')!;
    pre.textContent = '\n  exact source with indentation  \n';
    projections.push(enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} }));
    expect(
      [...root.querySelectorAll('[data-code-example-projected-tab]')].map((tab) => tab.textContent)
    ).toEqual(['React', 'Web Components']);
    expect(pre.textContent).toBe('\n  exact source with indentation  \n');
  });

  it.each(['list', 'content'])(
    'restores source and fallback if the real %s fails role admission',
    (part) => {
      const { root, list, tabs, panels } = fixture();
      const source = panels.map((panel) => panel.querySelector('pre'));
      const getAttribute = Element.prototype.getAttribute;
      vi.spyOn(Element.prototype, 'getAttribute').mockImplementation(function (
        this: Element,
        name: string
      ) {
        if (name === 'role' && this.localName.endsWith(`tabs-${part}`)) return null;
        return getAttribute.call(this, name);
      });
      expect(() => enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} })).toThrow(
        'native controls retained'
      );
      expect(root.querySelector('[data-code-example-tabs-projection]')).toBeNull();
      expect(list.parentElement!.hidden).toBe(false);
      expect(panels.map((panel) => panel.parentElement)).toEqual([root, root]);
      expect(panels.map((panel) => panel.querySelector('pre'))).toEqual(source);
      expect(panels.map((panel) => panel.getAttribute('role'))).toEqual(['tabpanel', 'tabpanel']);
      expect(panels.map((panel) => panel.getAttribute('aria-labelledby'))).toEqual(['a', 'b']);
    }
  );

  it('retains an in-progress native keyboard interaction rather than hiding its focused tab', () => {
    const { root, list, tabs, panels } = fixture();
    tabs[0].focus();
    projections.push(enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} }));
    expect(root.querySelector('[data-code-example-tabs-projection]')).toBeNull();
    expect(document.activeElement).toBe(tabs[0]);
    expect(list.parentElement!.hidden).toBe(false);
  });

  it('does not reparent a panel containing the active source viewport', () => {
    const { root, list, tabs, panels } = fixture();
    const pre = panels[0].querySelector('pre')!;
    pre.tabIndex = 0;
    pre.focus();
    projections.push(enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} }));
    expect(root.querySelector('[data-code-example-tabs-projection]')).toBeNull();
    expect(document.activeElement).toBe(pre);
    expect(panels[0].parentElement).toBe(root);
  });

  it('does not accept a bubbled nested Tabs valueChange as a host change', () => {
    const { root, list, tabs, panels } = fixture();
    const changes: number[] = [];
    projections.push(
      enhanceCodeExampleTabs({ list, tabs, panels, onSelect: (index) => changes.push(index) })
    );
    panels[0].dispatchEvent(
      new CustomEvent('valueChange', { bubbles: true, detail: { value: '1' } })
    );
    expect(changes).toEqual([]);
    root
      .querySelector('[data-code-example-tabs-projection]')!
      .dispatchEvent(new CustomEvent('valueChange', { detail: { value: '1' } }));
    expect(changes).toEqual([1]);
  });

  it('projects standard default Tabs that wrap without scrolling for file strips', () => {
    const { root, list, tabs, panels } = fixture('', { host: false });
    const projection = enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} });
    projections.push(projection);
    const projectedList = root.querySelector<HTMLElement>('[data-code-example-tablist="file"]')!;
    expect(projectedList).not.toBeNull();
    expect(projectedList.getAttribute('role')).toBe('tablist');
    expect(projectedList.getAttribute('data-pui-style')).toContain('bg-muted');
    expect(projectedList.style.overflowX).not.toBe('auto');
    expect(projectedList.style.overflowY).not.toBe('auto');
    expect(projectedList.style.flexWrap).toBe('wrap');
    expect(projectedList.style.height).toBe('auto');
    const projectedTabs = [...projectedList.querySelectorAll<HTMLElement>('[role="tab"]')];
    for (const trigger of projectedTabs) {
      expect(trigger.style.flex).not.toBe('none');
      expect(Number.parseFloat(trigger.style.minWidth)).toBe(0);
      expect(trigger.style.whiteSpace).toBe('normal');
      expect(trigger.style.minHeight).toBe('');
    }
  });

  it('never measures reveal geometry or moves scroll offsets for file strips on select or focus', async () => {
    const clock = frameClock();
    const { root, list, tabs, panels } = fixture('', { host: false });
    const owner = enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} });
    projections.push(owner);
    clock.frame();
    const projectedList = root.querySelector<HTMLElement>('[data-code-example-tablist="file"]')!;
    const triggers = [...projectedList.querySelectorAll<HTMLElement>('[role="tab"]')];
    const viewportRead = vi
      .spyOn(projectedList, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(10, 20, 100, 32));
    const targetReads = triggers.map((trigger, index) =>
      vi
        .spyOn(trigger, 'getBoundingClientRect')
        .mockImplementation(() => new DOMRect(10 + index * 200, 20, 100, 26))
    );
    owner.select(1);
    await Promise.resolve();
    clock.frame();
    triggers[1]!.focus();
    expect(viewportRead).not.toHaveBeenCalled();
    for (const read of targetReads) expect(read).not.toHaveBeenCalled();
    expect(projectedList.scrollLeft).toBe(0);
    expect(projectedList.scrollTop).toBe(0);
  });
});

it('retains the host name and explicit availability in the real tab accessible text', () => {
  const { root, list, tabs, panels } = fixture();
  tabs[1].dataset.codeHostName = 'Vue 2';
  tabs[1].dataset.codeHostAvailability = '开发中';
  tabs[1].textContent = ' Vue 2 · 开发中 ';
  projections.push(enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} }));
  const trigger = root.querySelectorAll<HTMLElement>('[data-code-example-projected-tab]')[1];
  expect(trigger.dataset.codeHostName).toBe('Vue 2');
  expect(trigger.textContent).toBe('Vue 2 · 开发中');
  expect(trigger.querySelector('[data-code-host-status]')?.textContent).toBe(' · 开发中');
});

it('reveals clipped tabs using only the strip horizontal scroll', () => {
  const { list, tabs } = fixture();
  list.getBoundingClientRect = () => ({ left: 20, right: 220, width: 200 }) as DOMRect;
  tabs[1].getBoundingClientRect = () => ({ left: 240, right: 340, width: 100 }) as DOMRect;
  list.scrollTop = 31;
  revealCodeExampleTab(tabs[1], list);
  expect(list.scrollLeft).toBe(120);
  expect(list.scrollTop).toBe(31);
  tabs[0].getBoundingClientRect = () => ({ left: -100, right: 0, width: 100 }) as DOMRect;
  revealCodeExampleTab(tabs[0], list);
  expect(list.scrollLeft).toBe(0);
  expect(list.scrollTop).toBe(31);
});

it('keeps the host strip on one horizontally scrollable underline row with zero vertical scrollability', () => {
  const clock = frameClock();
  const { root, list, tabs, panels } = fixture();
  list.dataset.codeHostTabs = '';
  const projection = enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} });
  projections.push(projection);
  const projectedList = root.querySelector<HTMLElement>('[data-code-example-tablist="host"]')!;
  expect(projectedList.getAttribute('data-pui-style')).toContain('bg-transparent');
  expect(projectedList.style.overflowX).toBe('auto');
  expect(projectedList.style.overflowY).toBe('hidden');
  expect(projectedList.style.flexWrap).toBe('nowrap');
  expect(projectedList.style.minHeight).toBe('');
  expect(root.querySelector('[data-code-host-overflow]')).toBeNull();
  clock.frame();
  projection.destroy();
  expect(root.querySelector('[data-code-example-tablist="host"]')).toBeNull();
});

describe('CodeExample selection and native layout phases', () => {
  it('defers initial host reveal geometry until the scheduled animation frame', () => {
    const clock = frameClock();
    const { root, list, tabs, panels } = fixture();
    list.dataset.codeHostTabs = '';
    projections.push(enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} }));
    expect(root.querySelector('[data-code-example-tablist]')?.getAttribute('role')).toBe('tablist');
    const { viewportRead, targetReads } = nativeGeometry(root);
    expect(viewportRead).not.toHaveBeenCalled();
    for (const read of targetReads) expect(read).not.toHaveBeenCalled();
    clock.frame();
    expect(viewportRead).toHaveBeenCalledOnce();
    expect(targetReads[0]).toHaveBeenCalledOnce();
  });

  it('commits both real owners before reading their reveal geometry', async () => {
    const clock = frameClock();
    const first = fixture('first-');
    const second = fixture('second-');
    const owners = [first, second].map(({ list, tabs, panels }) =>
      enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} })
    );
    projections.push(...owners);
    clock.frame();
    const selected = () =>
      [first, second].map(({ root }) =>
        root.querySelector('[data-code-example-projected-tab="1"]')?.getAttribute('aria-selected')
      );
    const atRead: Array<Array<string | null | undefined>> = [];
    const geometry = [first, second].map(({ root }) =>
      nativeGeometry(root, () => atRead.push(selected()))
    );
    owners.forEach((owner) => owner.select(1));
    await Promise.resolve();
    // The existing publication microtasks still commit selection immediately;
    // layout no longer forces a read between independent owners' DOM writes.
    expect(selected()).toEqual(['true', 'true']);
    expect(atRead).toEqual([]);
    clock.frame();
    expect(atRead).toEqual([
      ['true', 'true'],
      ['true', 'true'],
    ]);
    for (const { viewport } of geometry) {
      expect(viewport.scrollLeft).toBe(200);
      expect(viewport.scrollTop).toBe(29);
    }
  });

  it('reveals only the latest committed selection once in a frame', async () => {
    const clock = frameClock();
    const { root, list, tabs, panels } = fixture();
    const owner = enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} });
    projections.push(owner);
    clock.frame();
    const { viewport, triggers, viewportRead, targetReads } = nativeGeometry(root);
    for (const index of [1, 0, 1]) {
      owner.select(index);
      await Promise.resolve();
      expect(triggers[index].getAttribute('aria-selected')).toBe('true');
    }
    expect(viewportRead).not.toHaveBeenCalled();
    clock.frame();
    expect(viewportRead).toHaveBeenCalledOnce();
    expect(targetReads[0]).not.toHaveBeenCalled();
    expect(targetReads[1]).toHaveBeenCalledOnce();
    expect(viewport.scrollLeft).toBe(200);
    expect(viewport.scrollTop).toBe(29);
  });

  it('reveals an actual focused tab synchronously without waiting for a frame', () => {
    const clock = frameClock();
    const { root, list, tabs, panels } = fixture();
    const owner = enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} });
    projections.push(owner);
    clock.frame();
    const { viewport, triggers, viewportRead } = nativeGeometry(root);
    triggers[1].focus({ preventScroll: true });
    expect(document.activeElement).toBe(triggers[1]);
    expect(viewportRead).toHaveBeenCalledOnce();
    expect(viewport.scrollLeft).toBe(200);
    expect(viewport.scrollTop).toBe(29);
  });

  it('cancels a retired owner and lets a fresh owner reveal after reconnection', async () => {
    const clock = frameClock();
    const { root, list, tabs, panels } = fixture();
    const first = enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} });
    projections.push(first);
    clock.frame();
    const old = nativeGeometry(root);
    first.select(1);
    await Promise.resolve();
    expect(old.triggers[1].getAttribute('aria-selected')).toBe('true');
    expect(old.viewportRead).not.toHaveBeenCalled();
    const retiredCallbacks = [...clock.pending.values()];
    first.destroy();
    expect(clock.pending.size).toBe(0);
    const next = enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} });
    projections.push(next);
    const current = nativeGeometry(root);
    next.select(1);
    await Promise.resolve();
    for (const callback of retiredCallbacks) callback(performance.now());
    expect(old.viewportRead).not.toHaveBeenCalled();
    expect(current.viewportRead).not.toHaveBeenCalled();
    clock.frame();
    expect(current.triggers[1].getAttribute('aria-selected')).toBe('true');
    expect(current.viewportRead).toHaveBeenCalledOnce();
    expect(current.viewport.scrollLeft).toBe(200);
    expect(current.viewport.scrollTop).toBe(29);
  });

  it('keeps the existing immediate reveal fallback when animation frames are unavailable', async () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    vi.stubGlobal('cancelAnimationFrame', undefined);
    const { root, list, tabs, panels } = fixture();
    const owner = enhanceCodeExampleTabs({ list, tabs, panels, onSelect() {} });
    projections.push(owner);
    const { viewport, triggers, viewportRead } = nativeGeometry(root);
    owner.select(1);
    await Promise.resolve();
    expect(triggers[1].getAttribute('aria-selected')).toBe('true');
    expect(viewportRead).toHaveBeenCalledOnce();
    expect(viewport.scrollLeft).toBe(200);
    expect(viewport.scrollTop).toBe(29);
  });
});
