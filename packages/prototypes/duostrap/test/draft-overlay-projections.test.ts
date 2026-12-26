import { afterEach, describe, expect, it, vi } from 'vitest';
import * as adapterBase from '@proto.ui/adapter-base';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { afterTwoHostFrames } from '../../test-utils/host-rendering';
import { installModalPresentationHost } from './modal-presentation-host';
import {
  dialogClose,
  dialogCloseIcon,
  dialogFooter,
  dialogHeader,
  dialogContent,
  dialogDescription,
  dialogMask,
  dialogRoot,
  dialogTitle,
  dialogTrigger,
} from '../src/dialog';
import { hoverCardContent, hoverCardRoot, hoverCardTrigger } from '../src/hover-card';
import { tooltipContent, tooltipGroup, tooltipRoot, tooltipTrigger } from '../src/tooltip';
import { drawerContent, drawerFooter, drawerHeader, drawerRoot, drawerTitle } from '../src/drawer';

const useModalPresentationHost = installModalPresentationHost();

type Host = HTMLElement & { getExposes(): Record<string, unknown> };

const protos = [
  dialogRoot,
  dialogTrigger,
  dialogMask,
  dialogContent,
  dialogTitle,
  dialogDescription,
  dialogClose,
  dialogCloseIcon,
  dialogHeader,
  dialogFooter,
  hoverCardRoot,
  hoverCardTrigger,
  hoverCardContent,
  tooltipGroup,
  tooltipRoot,
  tooltipTrigger,
  tooltipContent,
  drawerRoot,
  drawerContent,
  drawerTitle,
  drawerHeader,
  drawerFooter,
] as const;
for (const proto of protos) AdaptToWebComponent(proto);

function stateValue<T>(element: Host, key: string): T {
  const expose = element.getExposes()[key];
  if (!expose || typeof expose !== 'object' || !('get' in expose))
    throw new Error(`[test] missing expose state: ${key}`);
  const reader = expose.get;
  if (typeof reader !== 'function') throw new Error(`[test] expose ${key} is not readable`);
  return reader.call(expose) as T;
}

function transitionState(element: Host): string | null {
  const exposes = element.getExposes();
  if (!('transitionState' in exposes)) return null;
  return stateValue<string>(element, 'transitionState');
}

async function flush(): Promise<void> {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}
async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}
async function completeTransitions(...elements: Host[]): Promise<void> {
  for (const element of elements) {
    const phase = transitionState(element);
    if (phase !== 'entering' && phase !== 'leaving') continue;
    const controls = element.getExposes()['controls'];
    if (controls && typeof controls === 'object' && 'complete' in controls) {
      const complete = controls.complete;
      if (typeof complete !== 'function') throw new Error('[test] controls.complete missing');
      complete.call(controls);
    } else {
      // Tooltip Content uses the 0.4 presence duration instead of Transition controls.
      await vi.advanceTimersByTimeAsync(150);
    }
  }
  await flush();
  if (elements.some((element) => transitionState(element) === 'closed')) {
    await afterTwoHostFrames();
    await flush();
  }
}

function appendDialog(parent: HTMLElement, props: Record<string, unknown> = {}) {
  const root = document.createElement(dialogRoot.name) as Host;
  const trigger = document.createElement(dialogTrigger.name) as Host;
  const mask = document.createElement(dialogMask.name) as Host;
  const content = document.createElement(dialogContent.name) as Host;
  const title = document.createElement(dialogTitle.name) as Host;
  const description = document.createElement(dialogDescription.name) as Host;
  const close = document.createElement(dialogClose.name) as Host;
  title.appendChild(document.createTextNode('Session preferences'));
  description.appendChild(document.createTextNode('Choose how sessions are restored.'));
  content.append(title, description, close);
  root.append(trigger, mask, content);
  setElementProps(root, props);
  parent.appendChild(root);
  return { root, trigger, mask, content, title, description, close };
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('prototypes/duostrap: dialog projection', () => {
  it('preserves passive header/footer slots and dismisses through the icon-only Close', async () => {
    const { root, mask, content } = appendDialog(document.body, { defaultOpen: true });
    const header = document.createElement(dialogHeader.name) as Host;
    const footer = document.createElement(dialogFooter.name) as Host;
    const icon = document.createElement(dialogCloseIcon.name) as Host;
    const heading = document.createTextNode('Preferences');
    header.append(heading);
    const authored = document.createTextNode('Confirm');
    footer.append(authored);
    content.append(header, footer, icon);
    await flush();
    expect(header.textContent).toBe('Preferences');
    expect(footer.textContent).toBe('Confirm');
    expect(icon.getAttribute('role')).toBe('button');
    expect(icon.getAttribute('aria-label')).toBe('Close');
    expect(icon.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    await completeTransitions(mask, content);
    icon.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(stateValue<boolean>(root, 'open')).toBe(false);
  });

  it('keeps passive footer command content opaque and dismisses through Close', async () => {
    const { root, mask, content, close } = appendDialog(document.body, { defaultOpen: true });
    const action = document.createElement('span');
    action.textContent = 'Cancel';
    close.append(action);
    await flush();
    await completeTransitions(mask, content);
    // Close owns the command; its authored content adds no second action owner.
    expect(close.classList.contains('opacity-20')).toBe(false);
    expect(close.style.opacity).not.toBe('0.2');
    expect(close.getAttribute('role')).toBe('button');
    expect(close.querySelectorAll('button, [role="button"], [tabindex]')).toHaveLength(0);
    action.click();
    await flush();
    expect(stateValue<boolean>(root, 'open')).toBe(false);
  });

  it('inherits open/close ownership, presence, and title/description relations', async ({
    onTestFinished,
  }) => {
    onTestFinished(useModalPresentationHost());
    const pendingPresentation = new Map<HTMLElement, () => void>();
    const createPresenceSink = adapterBase.createWebPresencePresentationSink;
    vi.spyOn(adapterBase, 'createWebPresencePresentationSink').mockImplementation(
      (host, effects, options) => {
        const sink = createPresenceSink(host, effects, options);
        return {
          ...sink,
          commit(frame) {
            // Delay actual host completion receipts to expose retained phases.
            // The real sink still projects style; no phase or input is mocked.
            sink.commit({
              ...frame,
              complete(binding, outcome) {
                pendingPresentation.set(host, () => frame.complete(binding, outcome));
              },
            });
          },
          release(view) {
            pendingPresentation.delete(host);
            sink.release(view);
          },
        };
      }
    );
    const releasePresentation = () => {
      const receipts = [...pendingPresentation.values()];
      pendingPresentation.clear();
      for (const receipt of receipts) receipt();
    };
    const { root, trigger, mask, content, title, description, close } = appendDialog(
      document.body,
      { a11yLabel: 'Session preferences' }
    );
    await flush();

    expect(stateValue<boolean>(root, 'open')).toBe(false);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
    expect(mask.hasAttribute('data-pui-view-detached')).toBe(true);
    expect(stateValue<boolean>(trigger, 'disabled')).toBe(false);

    trigger.focus();
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(stateValue<boolean>(root, 'open')).toBe(true);
    expect(transitionState(content)).toBe('entering');
    expect(transitionState(mask)).toBe('entering');
    expect(content.getAttribute('role')).toBe('dialog');
    expect(content.getAttribute('aria-modal')).toBe('true');
    expect(content.getAttribute('aria-labelledby')).toBe(title.id);
    expect(content.getAttribute('aria-describedby')).toBe(description.id);

    // The installed finite CSS produces a real host receipt asynchronously.
    await vi.waitFor(() => expect(pendingPresentation.has(content)).toBe(true));
    expect(transitionState(content)).toBe('entering');
    releasePresentation();
    await completeTransitions(mask, content);
    expect(transitionState(content)).toBe('entered');
    expect(content.hasAttribute('data-pui-view-detached')).toBe(false);
    expect(document.activeElement).toBe(close);

    title.remove();
    description.remove();
    await flush();
    expect(content.hasAttribute('aria-labelledby')).toBe(false);
    expect(content.hasAttribute('aria-describedby')).toBe(false);
    expect(content.getAttribute('aria-label')).toBe('Session preferences');

    close.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(stateValue<boolean>(root, 'open')).toBe(false);
    expect(transitionState(content)).toBe('leaving');
    // The installed finite CSS produces a real host receipt asynchronously.
    await vi.waitFor(() => expect(pendingPresentation.has(content)).toBe(true));
    expect(transitionState(content)).toBe('leaving');
    releasePresentation();
    await completeTransitions(mask, content);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
    expect(mask.hasAttribute('data-pui-view-detached')).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it('routes Escape and outside dismissal through controlled requests without closing', async () => {
    const { root, mask, content } = appendDialog(document.body, { open: true });
    const requests: unknown[] = [];
    root.addEventListener('openChange', (event) => {
      if (event instanceof CustomEvent) requests.push(event.detail);
    });
    await flush();
    expect(stateValue<boolean>(root, 'open')).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(stateValue<boolean>(root, 'open')).toBe(true);
    expect(transitionState(content)).not.toBe('leaving');

    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await flush();
    expect(stateValue<boolean>(root, 'open')).toBe(true);
    expect(requests).toEqual([
      expect.objectContaining({ open: false, reason: 'escape', focusReason: 'keyboard' }),
      expect.objectContaining({ open: false, reason: 'outside.press', focusReason: 'pointer' }),
    ]);

    setElementProps(root, { open: false });
    await flush();
    expect(stateValue<boolean>(root, 'open')).toBe(false);
    await completeTransitions(mask, content);
  });

  it('inherits disabled suppression without retiring the trigger command', async () => {
    const { root, trigger, mask, content } = appendDialog(document.body, { disabled: true });
    const requests: unknown[] = [];
    root.addEventListener('openChange', (event) => {
      if (event instanceof CustomEvent) requests.push(event.detail);
    });
    await flush();
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(stateValue<boolean>(trigger, 'disabled')).toBe(true);
    expect(stateValue<boolean>(root, 'open')).toBe(false);
    expect(requests).toEqual([]);

    setElementProps(root, { disabled: false });
    await flush();
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();
    expect(stateValue<boolean>(trigger, 'disabled')).toBe(false);
    expect(stateValue<boolean>(root, 'open')).toBe(true);
    expect(requests).toEqual([
      expect.objectContaining({ open: true, reason: 'trigger.press', focusReason: 'pointer' }),
    ]);
    await completeTransitions(mask, content);
  });
});

describe('prototypes/duostrap: tooltip projection', () => {
  it('keeps Base openDelay timing and exposes tooltip semantics', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const root = document.createElement(tooltipRoot.name) as Host;
    const trigger = document.createElement(tooltipTrigger.name) as Host;
    const content = document.createElement(tooltipContent.name) as Host;
    content.appendChild(document.createTextNode('Supplementary description'));
    root.append(trigger, content);
    document.body.appendChild(root);
    await flush();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(699);
    expect(stateValue<boolean>(root, 'open')).toBe(false);
    await advance(1);
    expect(stateValue<boolean>(root, 'open')).toBe(true);

    expect(trigger.getAttribute('aria-describedby')).toBe(content.id);
    expect(content.getAttribute('role')).toBe('tooltip');

    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(100);
    expect(stateValue<boolean>(root, 'open')).toBe(false);
  });

  it('keeps group warm handoff between sibling tooltips', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const group = document.createElement(tooltipGroup.name) as Host;
    const firstRoot = document.createElement(tooltipRoot.name) as Host;
    const firstTrigger = document.createElement(tooltipTrigger.name) as Host;
    const firstContent = document.createElement(tooltipContent.name) as Host;
    const secondRoot = document.createElement(tooltipRoot.name) as Host;
    const secondTrigger = document.createElement(tooltipTrigger.name) as Host;
    const secondContent = document.createElement(tooltipContent.name) as Host;
    firstRoot.append(firstTrigger, firstContent);
    secondRoot.append(secondTrigger, secondContent);
    group.append(firstRoot, secondRoot);
    document.body.appendChild(group);
    await flush();

    firstTrigger.dispatchEvent(new Event('pointerenter'));
    await advance(700);
    expect(stateValue<boolean>(firstRoot, 'open')).toBe(true);

    firstTrigger.dispatchEvent(new Event('pointerleave'));
    secondTrigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(stateValue<boolean>(secondRoot, 'open')).toBe(true);
    expect(stateValue<boolean>(firstRoot, 'open')).toBe(false);
    await completeTransitions(firstContent);
    expect(firstContent.hasAttribute('data-pui-view-detached')).toBe(true);

    // Retiring the active owner restores the cold delay rather than keeping a stale warmth lease.
    secondRoot.remove();
    await flush();
    firstTrigger.dispatchEvent(new Event('pointerenter'));
    await advance(699);
    expect(stateValue<boolean>(firstRoot, 'open')).toBe(false);
    await advance(1);
    expect(stateValue<boolean>(firstRoot, 'open')).toBe(true);

    firstTrigger.dispatchEvent(new Event('pointerleave'));
    await advance(100);
    expect(stateValue<boolean>(firstRoot, 'open')).toBe(false);
    await advance(300);
    firstTrigger.dispatchEvent(new Event('pointerenter'));
    await advance(699);
    expect(stateValue<boolean>(firstRoot, 'open')).toBe(false);
    await advance(1);
    expect(stateValue<boolean>(firstRoot, 'open')).toBe(true);
  });

  it('keeps Tooltip controlled requests and withdraws only its description relation', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const root = document.createElement(tooltipRoot.name) as Host;
    const trigger = document.createElement(tooltipTrigger.name) as Host;
    const content = document.createElement(tooltipContent.name) as Host;
    const requests: unknown[] = [];
    trigger.setAttribute('aria-describedby', 'host-help');
    content.appendChild(document.createTextNode('Tooltip description'));
    setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
    root.addEventListener('openChange', (event) => {
      if (event instanceof CustomEvent) requests.push(event.detail);
    });
    root.append(trigger, content);
    document.body.appendChild(root);
    await flush();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(stateValue<boolean>(root, 'open')).toBe(false);
    expect(requests.at(-1)).toMatchObject({ open: true, reason: 'trigger.pointerenter' });
    expect(trigger.getAttribute('aria-describedby')).toBe('host-help');

    setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
    await flush();
    await completeTransitions(content);
    expect(trigger.getAttribute('aria-describedby')).toBe(`host-help ${content.id}`);
    expect(content.getAttribute('role')).toBe('tooltip');
    expect(content.hasAttribute('tabindex')).toBe(false);
    expect(trigger.getAttribute('role')).toBeNull();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await advance(0);
    expect(stateValue<boolean>(root, 'open')).toBe(true);
    expect(transitionState(content)).not.toBe('leaving');
    expect(requests.at(-1)).toMatchObject({ open: false, reason: 'escape' });

    content.remove();
    await flush();
    expect(trigger.getAttribute('aria-describedby')).toBe('host-help');
  });
});

describe('prototypes/duostrap: hover-card projection', () => {
  it('keeps 700/300ms delays and the trigger-to-content hover bridge', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const root = document.createElement(hoverCardRoot.name) as Host;
    const trigger = document.createElement(hoverCardTrigger.name) as Host;
    const content = document.createElement(hoverCardContent.name) as Host;
    content.appendChild(document.createTextNode('Preview body'));
    root.append(trigger, content);
    document.body.appendChild(root);
    await flush();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(699);
    const ink = (trigger.getAttribute('data-pui-style') ?? '').split(/\s+/);
    expect(ink).toContain('text-foreground');
    expect(ink).toContain('underline');
    expect(ink).not.toContain('text-[#005580]');
    expect(stateValue<boolean>(root, 'open')).toBe(false);
    await advance(1);
    expect(stateValue<boolean>(root, 'open')).toBe(true);
    expect(transitionState(content)).toBe('entering');
    await advance(150);
    expect(transitionState(content)).toBe('entered');

    // Bridge: leaving the trigger for the open content stays open past closeDelay.
    trigger.dispatchEvent(new Event('pointerleave'));
    content.dispatchEvent(new Event('pointerenter'));
    await advance(300);
    expect(stateValue<boolean>(root, 'open')).toBe(true);

    content.dispatchEvent(new Event('pointerleave'));
    await advance(299);
    expect(stateValue<boolean>(root, 'open')).toBe(true);
    await advance(1);
    expect(stateValue<boolean>(root, 'open')).toBe(false);
  });

  it('keeps HoverCard controlled refusal independent of its content fade', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const root = document.createElement(hoverCardRoot.name) as Host;
    const trigger = document.createElement(hoverCardTrigger.name) as Host;
    const content = document.createElement(hoverCardContent.name) as Host;
    const requests: unknown[] = [];
    setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
    root.addEventListener('openChange', (event) => {
      if (event instanceof CustomEvent) requests.push(event.detail);
    });
    root.append(trigger, content);
    document.body.appendChild(root);
    await flush();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(stateValue<boolean>(root, 'open')).toBe(false);
    expect(requests.at(-1)).toMatchObject({ open: true, reason: 'trigger.pointerenter' });
    expect(trigger.getAttribute('role')).toBeNull();
    expect(content.getAttribute('role')).toBeNull();

    setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
    await flush();
    await advance(150);
    await afterTwoHostFrames();
    await flush();
    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(0);
    expect(stateValue<boolean>(root, 'open')).toBe(true);
    expect(transitionState(content)).not.toBe('leaving');
    expect(requests.at(-1)).toMatchObject({ open: false, reason: 'trigger.pointerleave' });

    setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
    await flush();
    expect(stateValue<boolean>(root, 'open')).toBe(false);
    expect(transitionState(content)).toBe('leaving');
    expect(content.hasAttribute('data-pui-view-detached')).toBe(false);
    await advance(150);
    await afterTwoHostFrames();
    await flush();
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
  });
});

describe('prototypes/duostrap: drawer header/footer projection', () => {
  it('keeps nested title relationships and caller footer nodes through header withdrawal', async () => {
    const root = document.createElement(drawerRoot.name) as Host;
    const content = document.createElement(drawerContent.name) as Host;
    const header = document.createElement(drawerHeader.name) as Host;
    const title = document.createElement(drawerTitle.name) as Host;
    const footer = document.createElement(drawerFooter.name) as Host;
    const action = document.createElement('button');
    setElementProps(root, { defaultOpen: true });
    title.appendChild(document.createTextNode('Filters'));
    action.textContent = 'Apply filters';
    footer.appendChild(action);
    header.appendChild(title);
    content.append(header, footer);
    root.appendChild(content);
    document.body.appendChild(root);
    await flush();

    await completeTransitions(content);
    expect(content.getAttribute('aria-labelledby')).toBe(title.id);
    header.remove();
    await flush();
    expect(content.getAttribute('aria-labelledby')).toBeNull();
    expect(footer.querySelector('button')).toBe(action);
    content.prepend(header);
    await flush();
    expect(content.getAttribute('aria-labelledby')).toBe(title.id);
    expect(footer.querySelector('button')).toBe(action);
  });
});
