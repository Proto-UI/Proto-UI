import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  asAccessible,
  createAnatomyFamily,
  definePrototype,
  type DismissReason,
  type PresenceSample,
} from '@proto.ui/core/authoring';

const FAMILY = createAnatomyFamily('AuthoringOverlay', {
  roles: { root: {}, anchor: {}, layer: {} },
  relations: [
    { kind: 'contains', parent: 'root', child: 'anchor' },
    { kind: 'contains', parent: 'root', child: 'layer' },
  ],
});
const asked: DismissReason[] = [];
const phases: PresenceSample['phase'][] = [];

const root = definePrototype({
  name: 'authoring-overlay-root',
  setup(def) {
    def.anatomy.claim(FAMILY, { role: 'root' });
    return (r) => r.slot();
  },
});
const anchor = definePrototype({
  name: 'authoring-overlay-anchor',
  setup(def) {
    def.anatomy.claim(FAMILY, { role: 'anchor' });
    return (r) => r.slot();
  },
});
const layer = definePrototype({
  name: 'authoring-overlay-layer',
  setup(def) {
    def.anatomy.claim(FAMILY, { role: 'layer' });
    const props = def.props.define({
      open: { type: 'boolean', default: false },
      protect: { type: 'boolean', default: false },
      duration: { type: 'number', default: 0 },
      portal: { type: 'boolean', default: true },
      trap: { type: 'boolean', default: false },
      loop: { type: 'boolean', default: false },
      side: { type: 'enum', options: ['top', 'bottom'], default: 'bottom' },
      by: { type: 'enum', options: ['keyboard', 'pointer'], default: 'keyboard' },
      entry: { type: 'enum', options: ['first', 'container', 'manual'], default: 'first' },
    });
    const dismiss = def.action<[DismissReason], void>('dismiss', (_run, reason) => {
      asked.push(reason);
    });
    const phase = def.state.define<PresenceSample['phase']>('phase', {
      initialize: () => 'absent',
    });
    const sample = def.action<[PresenceSample], void>('sample', (run, next) => {
      phases.push(next.phase);
      run.set(phase, next.phase);
    });
    const outside = def.derive('outside', (read) => !read.get(props.protect));
    def.view.overlay({ open: props.open, family: FAMILY, trigger: 'anchor', portal: props.portal });
    def.view.positioning({ placement: props.side, align: 'start', sideOffset: 4 });
    def.view.boundary({
      closeOnEscape: true,
      closeOnOutsidePress: outside,
      closeOnFocusOutside: outside,
      onDismiss: dismiss,
    });
    def.view.focusScope({
      entry: props.entry,
      restore: 'none',
      reason: props.by,
      trap: props.trap,
      loop: props.loop,
    });
    def.view.presence({
      present: props.open,
      mode: 'transition',
      duration: props.duration,
      onSample: sample,
    });
    asAccessible().state(
      'busy',
      def.derive('moving', (read) => read.get(phase) === 'unmounting')
    );
    return (r) => r.slot();
  },
});

const fading = definePrototype({
  name: 'authoring-overlay-fading',
  setup(def) {
    const props = def.props.define({ open: { type: 'boolean', default: false } });
    const there = def.state.define<boolean>('there', { initialize: () => false });
    const sample = def.action<[PresenceSample], void>('sample', (run, { phase }) => {
      phases.push(phase);
      run.set(there, phase === 'mounting' || phase === 'present');
    });
    def.view.presence({
      present: props.open,
      mode: 'transition',
      until: 'motion',
      onSample: sample,
    });
    def.view.motion({
      scale: 1,
      opacity: def.derive<number>('shown', (read) => (read.get(there) ? 1 : 0)),
      response: 0.373,
      damping: 0.85,
    });
    return (r) => r.slot();
  },
});

const retainedDismissals: DismissReason[] = [];
const retained = definePrototype({
  name: 'authoring-overlay-retained',
  setup(def) {
    def.anatomy.claim(FAMILY, { role: 'layer' });
    const props = def.props.define({
      open: { type: 'boolean', default: false },
      present: { type: 'boolean', default: false },
      duration: { type: 'number', default: 0 },
    });
    const presence = def.view.presence({
      present: props.present,
      mode: 'transition',
      duration: props.duration,
    });
    def.expose.value('presence', presence);
    def.view.overlay({ open: props.open, family: FAMILY, trigger: 'anchor', portal: true });
    def.view.positioning({ placement: 'bottom', align: 'start' });
    def.view.boundary({
      closeOnEscape: true,
      onDismiss: def.action<[DismissReason], void>('dismiss', (_run, reason) => {
        retainedDismissals.push(reason);
      }),
    });
    return (r) => r.slot();
  },
});

for (const proto of [root, anchor, layer, fading, retained]) AdaptToWebComponent(proto as never);

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
async function fixture(props: Record<string, unknown> = {}) {
  asked.length = phases.length = 0;
  const nodes = {
    root: document.createElement(root.name),
    anchor: document.createElement(anchor.name),
    layer: document.createElement(layer.name),
    inside: document.createElement('button'),
    outside: document.createElement('button'),
  };
  setElementProps(nodes.layer, props);
  nodes.layer.append(nodes.inside);
  nodes.root.append(nodes.anchor, nodes.layer);
  document.body.append(nodes.root, nodes.outside);
  await flush();
  return {
    ...nodes,
    set: (next: object) => (setElementProps(nodes.layer, next as never), flush()),
  };
}
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
  vi.useRealTimers();
});
const escape = (node: Element) =>
  node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
const press = (node: Element) => {
  node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
  node.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true }));
};

it('asks its owner for each dismissal and stays open until the owner closes it', async () => {
  const view = await fixture({ open: true });
  expect(view.layer.parentNode).toBe(document.body);
  escape(view.inside);
  await flush();
  press(view.outside);
  await flush();
  view.outside.focus();
  await flush();
  expect(asked).toEqual(['escape', 'outside.press', 'focus.outside']);
  expect(view.layer.isConnected).toBe(true);
  // A press on the part that the layer belongs to is not outside.
  press(view.anchor);
  await flush();
  expect(asked).toHaveLength(3);
  await view.set({ open: true, protect: true });
  press(view.outside);
  await flush();
  expect(asked).toHaveLength(3);
  escape(view.inside);
  await flush();
  expect(asked).toHaveLength(4);
  await view.set({ open: false });
  await vi.waitFor(() => expect(phases.at(-1)).toBe('absent'));
  // Nobody can see or reach a closed layer.
  await vi.waitFor(() => expect(view.layer.hasAttribute('data-pui-view-detached')).toBe(true));
  escape(view.outside);
  await flush();
  expect(asked).toHaveLength(4);
});

it('moves the focus in once for each opening, with the given reason', async () => {
  const view = await fixture();
  expect(view.layer.hasAttribute('data-pui-view-detached')).toBe(true);
  const focus = vi.spyOn(view.inside, 'focus');
  await view.set({ open: true, by: 'pointer' });
  await vi.waitFor(() => expect(document.activeElement).toBe(view.inside));
  expect(focus).toHaveBeenCalledTimes(1);
  expect(focus.mock.calls[0]).toEqual([{ preventScroll: true, focusVisible: false }]);
  view.outside.focus();
  await view.set({ open: true, by: 'keyboard', side: 'top' });
  expect(document.activeElement).toBe(view.outside);
  await view.set({ open: false });
  focus.mockClear();
  await view.set({ open: true, by: 'keyboard' });
  await vi.waitFor(() => expect(document.activeElement).toBe(view.inside));
  expect(focus).toHaveBeenCalledTimes(1);
  expect(focus.mock.calls[0]).toEqual([{ preventScroll: true }]);
});

it('takes the entry of the focus from its handle at each opening', async () => {
  const view = await fixture({ trap: true, loop: true });
  const open = async (entry: string) => {
    view.outside.focus();
    await view.set({ open: true, trap: true, loop: true, entry });
    await vi.waitFor(() => expect(view.layer.hasAttribute('data-pui-view-detached')).toBe(false));
    await flush();
    return document.activeElement;
  };
  const close = () => view.set({ open: false, trap: true, loop: true });
  expect(await open('container')).toBe(view.layer);
  // Tab goes on to what is inside, and the layer is no stop of its own.
  expect(view.layer.tabIndex).toBe(-1);
  await vi.waitFor(() => expect(view.layer.style.visibility).not.toBe('hidden'));
  view.layer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  await flush();
  expect(document.activeElement).toBe(view.inside);
  // An open layer does not move the focus again.
  await view.set({ open: true, trap: true, loop: true, entry: 'container' });
  expect(document.activeElement).toBe(view.inside);
  await close();
  expect(await open('manual')).toBe(view.outside);
  await close();
  expect(await open('first')).toBe(view.inside);
  await close();
  expect(await open('container')).toBe(view.layer);
});

it('keeps the leaving view for its duration and turns back from there', async () => {
  vi.useFakeTimers();
  const view = await fixture({ open: true, duration: 100 });
  expect(phases).toEqual(['mounting']);
  vi.advanceTimersByTime(100);
  await flush();
  expect(phases.at(-1)).toBe('present');
  await view.set({ open: false, duration: 100 });
  expect(phases.at(-1)).toBe('unmounting');
  expect(view.layer.getAttribute('aria-busy')).toBe('true');
  vi.advanceTimersByTime(60);
  await view.set({ open: true, duration: 100 });
  expect(phases.at(-1)).toBe('mounting');
  vi.advanceTimersByTime(60);
  await flush();
  expect(phases.at(-1)).toBe('mounting');
  vi.advanceTimersByTime(40);
  await flush();
  expect(phases.at(-1)).toBe('present');
  await view.set({ open: false, duration: 100 });
  vi.advanceTimersByTime(100);
  await flush();
  expect(phases.slice(1)).toEqual([
    'present',
    'unmounting',
    'mounting',
    'present',
    'unmounting',
    'absent',
  ]);
});

it('ends a leave quietly when the part is taken away in the middle of it', async () => {
  const problem = vi.fn((event: Event) => event.preventDefault());
  window.addEventListener('unhandledrejection', problem);
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const view = await fixture({ open: true, duration: 100 });
  await vi.waitFor(() => expect(phases.at(-1)).toBe('present'));
  await view.set({ open: false, duration: 100 });
  expect(phases.at(-1)).toBe('unmounting');
  view.root.remove();
  view.layer.remove();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(phases.at(-1)).toBe('absent');
  expect([problem.mock.calls, errors.mock.calls]).toEqual([[], []]);
  window.removeEventListener('unhandledrejection', problem);
  errors.mockRestore();
});

it('resets an entering phase quietly when the part is taken away in the middle of it', async () => {
  vi.useFakeTimers();
  const view = await fixture({ open: true, duration: 100 });
  expect(phases).toEqual(['mounting']);
  view.root.remove();
  view.layer.remove();
  await flush();
  expect(phases).toEqual(['mounting', 'absent']);
});

it('lets the motion of the layer end the leave, and turns back on the way', async () => {
  let now = 0;
  let waiting: (() => void)[] = [];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (step: () => void) => waiting.push(step));
  vi.stubGlobal('cancelAnimationFrame', () => {
    waiting = [];
  });
  const run = async (ms: number) => {
    for (const end = now + ms; now < end; ) {
      now += 10;
      for (const step of waiting.splice(0)) step();
      await flush();
    }
    // The end of a phase enters the part as a delay of 0 ms.
    await new Promise((resolve) => setTimeout(resolve));
    await flush();
  };
  phases.length = 0;
  const panel = document.createElement(fading.name);
  setElementProps(panel, { open: true });
  document.body.append(panel);
  await flush();
  const shown = () => Number(panel.style.opacity || 1);
  expect([phases, shown()]).toEqual([['mounting'], 0]);
  await run(100);
  expect(shown()).toBeGreaterThan(0.2);
  await run(900);
  expect([phases, shown()]).toEqual([['mounting', 'present'], 1]);
  const set = (open: boolean) => (setElementProps(panel, { open } as never), flush());
  await set(false);
  await run(60);
  const left = shown();
  expect(left).toBeLessThan(1);
  await set(true);
  await run(10);
  expect(Math.abs(shown() - left)).toBeLessThan(0.2);
  await run(900);
  await set(false);
  await run(100);
  expect(phases.at(-1)).toBe('unmounting');
  await run(500);
  expect(phases.slice(2)).toEqual(['unmounting', 'mounting', 'present', 'unmounting', 'absent']);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('follows trap and loop while it is open', async () => {
  const view = await fixture({ open: true });
  const last = view.layer.appendChild(document.createElement('button'));
  /** Whether Tab on the last control of the layer goes to its first one. */
  const wraps = async (props: object) => {
    await view.set({ open: true, ...props });
    last.focus();
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    await flush();
    return document.activeElement === view.inside;
  };
  expect(await wraps({ trap: false })).toBe(false);
  expect(await wraps({ trap: true, loop: true })).toBe(true);
  expect(await wraps({ trap: true, loop: false })).toBe(false);
  expect(await wraps({ trap: false, loop: true })).toBe(false);
});

it('follows portal while it is open and keeps holding the focus', async () => {
  const view = await fixture({ open: true, portal: false, trap: true, loop: true });
  expect(view.layer.parentNode).toBe(view.root);
  for (const portal of [true, false]) {
    await view.set({ open: true, portal, trap: true, loop: true });
    expect(view.layer.parentNode).toBe(portal ? document.body : view.root);
    await vi.waitFor(() => expect(view.layer.style.visibility).not.toBe('hidden'));
    view.inside.focus();
    const last = view.layer.appendChild(document.createElement('button'));
    last.focus();
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    await flush();
    expect(document.activeElement).toBe(view.inside);
    last.remove();
  }
});

it('keeps overlay viewActive separate from retained lifecycle presence', async () => {
  retainedDismissals.length = 0;
  const rootNode = document.createElement(root.name);
  const anchorNode = document.createElement(anchor.name);
  const layerNode = document.createElement(retained.name) as HTMLElement & {
    getExposes(): { presence: { setPresent(shown: boolean): void } };
  };
  setElementProps(layerNode, { open: true, present: false });
  rootNode.append(anchorNode, layerNode);
  document.body.append(rootNode);
  await flush();
  const set = async (props: object) => {
    setElementProps(layerNode, props as never);
    await flush();
  };
  // The absent phase drives viewActive only; the default lifecycle presence stays mounted.
  expect(layerNode.parentNode).toBe(rootNode);
  expect(layerNode.hasAttribute('data-pui-view-detached')).toBe(false);
  escape(layerNode);
  await flush();
  expect(retainedDismissals).toEqual([]);
  // closedViewRetained: setPresent(true) keeps the view while viewActive remains false.
  layerNode.getExposes().presence.setPresent(true);
  await flush();
  expect(layerNode.parentNode).toBe(rootNode);
  expect(layerNode.hasAttribute('data-pui-view-detached')).toBe(false);
  escape(layerNode);
  await flush();
  expect(retainedDismissals).toEqual([]);
  // The present phase activates overlay resources and portals the layer.
  await set({ open: true, present: true });
  await vi.waitFor(() => expect(layerNode.parentNode).toBe(document.body));
  expect(layerNode.hasAttribute('data-pui-view-detached')).toBe(false);
  escape(layerNode);
  await flush();
  expect(retainedDismissals).toEqual(['escape']);
  // The absent phase deactivates overlay resources but retained lifecycle keeps the view attached.
  await set({ open: true, present: false });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await flush();
  escape(layerNode);
  await flush();
  expect(retainedDismissals).toEqual(['escape']);
  expect(layerNode.isConnected).toBe(true);
  expect(layerNode.hasAttribute('data-pui-view-detached')).toBe(false);
  rootNode.remove();
});

const panel = definePrototype({
  name: 'authoring-overlay-panel',
  setup(def) {
    const props = def.props.define({
      side: { type: 'enum', options: ['top', 'bottom'], default: 'bottom' },
      share: { type: 'number', default: 0.25 },
    });
    def.view.overlay({
      open: true,
      portal: false,
      availableSpace: true,
      availableLayout: {
        edge: props.side,
        extent: 'fraction',
        fraction: props.share,
        maximum: { unit: 'logical', value: 400 },
      },
    });
    return (r) => r.slot();
  },
});

it('the layout of a panel follows its handles', async () => {
  // Paint containment makes this element the screen.
  const screen = document.createElement('div');
  screen.style.setProperty('contain', 'paint');
  Object.defineProperty(screen, 'clientWidth', { value: 800 });
  Object.defineProperty(screen, 'clientHeight', { value: 1000 });
  document.body.append(screen);
  AdaptToWebComponent(panel as never);
  const element = document.createElement('authoring-overlay-panel');
  screen.append(element);
  await vi.waitFor(() => expect(element.style.height).toBe('100px'));
  expect(element.style.top).toBe('1000px');
  setElementProps(element, { side: 'top', share: 0.5 } as never);
  await vi.waitFor(() => expect(element.style.height).toBe('200px'));
  expect(element.style.top).toBe('0px');
});
