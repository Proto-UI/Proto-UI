import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeWithHost, type RuntimeHost } from '@proto.ui/runtime';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import {
  AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP,
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { RULE_META_GET_CAP, RULE_META_PREFERENCE_SOURCE_CAP } from '@proto.ui/module-rule-meta';
import { VISUAL_FEEDBACK_SINK_CAP, type VisualFeedbackFrame } from '@proto.ui/module-feedback';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  dropdownRoot,
  dropdownTrigger,
  dropdownContent,
  dropdownGroup,
  dropdownItem,
  dropdownLabel,
  dropdownCheckboxItem,
} from '../src/dropdown';
import {
  contextMenuRoot,
  contextMenuContent,
  contextMenuGroup,
  contextMenuItem,
  contextMenuLabel,
} from '../src/context-menu';
import { menubarRoot, menubarContent, menubarItem } from '../src/menubar';
import { toastRoot } from '../src/toast';
import { formRoot, formSubmit, formReset } from '../src/form';
import { autocompleteRoot, autocompleteTrigger } from '../src/autocomplete';
import { tableRoot, tableRow } from '../src/table';
import { inputOtpRoot, inputOtpSlot } from '../src/input-otp';
import { navigationMenuRoot, navigationMenuTrigger } from '../src/navigation-menu';

for (const proto of [
  dropdownRoot,
  dropdownTrigger,
  dropdownContent,
  dropdownGroup,
  dropdownItem,
  dropdownLabel,
  dropdownCheckboxItem,
  contextMenuRoot,
  contextMenuContent,
  contextMenuGroup,
  contextMenuItem,
  contextMenuLabel,
  menubarRoot,
  menubarContent,
  menubarItem,
  toastRoot,
  tableRoot,
  tableRow,
  inputOtpRoot,
  inputOtpSlot,
  navigationMenuRoot,
  navigationMenuTrigger,
]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));
};

afterEach(async () => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  await flush();
});

function stubMatchMedia(queries: Record<string, boolean>) {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    matches: Boolean(queries[query]),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

function runVisualFrame(
  parentProto: any,
  proto: any,
  initialProps: Record<string, unknown>,
  meta: Record<string, unknown>
) {
  const frames: VisualFeedbackFrame[] = [];
  const parentToken = new EventTarget();
  const token = new EventTarget();
  const parents = new Map<unknown, unknown>([
    [parentToken, null],
    [token, parentToken],
  ]);
  const protos = new Map<unknown, unknown>([
    [parentToken, parentProto],
    [token, proto],
  ]);
  const makeHost = (
    currentProto: any,
    currentToken: EventTarget,
    props: Record<string, unknown>,
    capture: boolean
  ): RuntimeHost<any> => ({
    prototypeName: currentProto.name,
    getRawProps: () => props,
    commit: (_children, signal) => signal?.done(),
    schedule: (task) => task(),
    onRuntimeReady: (wiring) => {
      wiring.attach('anatomy', [
        [ANATOMY_INSTANCE_TOKEN_CAP, currentToken],
        [ANATOMY_PARENT_CAP, (t: unknown) => parents.get(t) ?? null],
        [ANATOMY_GET_PROTO_CAP, (t: unknown) => (protos.get(t) as any) ?? null],
      ]);
      wiring.attach('as-trigger', [
        [AS_TRIGGER_INSTANCE_CAP, currentToken],
        [AS_TRIGGER_PARENT_CAP, (t: unknown) => parents.get(t) ?? null],
        [AS_TRIGGER_GET_PROTO_CAP, (t: unknown) => (protos.get(t) as any) ?? null],
        [AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP, () => currentToken],
      ]);
      wiring.attach('context', [
        [CONTEXT_INSTANCE_TOKEN_CAP, currentToken],
        [CONTEXT_PARENT_CAP, (t: unknown) => parents.get(t) ?? null],
      ]);
      wiring.attach('event', [
        [EVENT_ROOT_TARGET_CAP, () => currentToken],
        [EVENT_GLOBAL_TARGET_CAP, () => window],
      ]);
      const getter = (key: string) => meta[key];
      wiring.attach('rule-meta', [
        [RULE_META_GET_CAP, getter],
        [
          RULE_META_PREFERENCE_SOURCE_CAP,
          {
            getter,
            subscribe: () => () => {},
          },
        ],
      ]);
      if (capture) {
        wiring.attach('feedback', [
          [
            VISUAL_FEEDBACK_SINK_CAP,
            {
              commit: (frame: VisualFeedbackFrame) => frames.push(frame),
              release() {},
            },
          ],
        ]);
      }
    },
  });
  const parentExec = executeWithHost(parentProto, makeHost(parentProto, parentToken, {}, false));
  const executed = executeWithHost(proto, makeHost(proto, token, initialProps, true));
  executed.controller.update();
  return {
    frames,
    cleanup() {
      executed.invokeUnmounted();
      parentExec.invokeUnmounted();
    },
  };
}

describe('liquid-glass reactivity, meta keys, prominent tint, and pointer resets', () => {
  it('updates dropdown-trigger chevron reactively and sets aria-hidden="true"', async () => {
    const root = document.createElement(dropdownRoot.name);
    const trigger = document.createElement(dropdownTrigger.name);
    trigger.textContent = 'Menu';
    setElementProps(trigger, { indicator: false });
    root.append(trigger);
    document.body.append(root);
    await flush();

    expect(trigger.querySelector('svg')).toBeNull();

    setElementProps(trigger, { indicator: true });
    await flush();
    const svg = trigger.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');

    setElementProps(trigger, { indicator: false });
    await flush();
    expect(trigger.querySelector('svg')).toBeNull();
  });

  it('re-renders toast-root status SVG when type changes', async () => {
    const el = document.createElement(toastRoot.name);
    setElementProps(el, { defaultOpen: true, type: 'loading' });
    document.body.append(el);
    await flush();

    const loadingHtml = el.querySelector('svg')?.innerHTML ?? '';
    expect(loadingHtml).toContain('M21 12a9');

    setElementProps(el, { defaultOpen: true, type: 'success' });
    await flush();
    const successHtml = el.querySelector('svg')?.innerHTML ?? '';
    expect(successHtml).not.toBe(loadingHtml);
    expect(successHtml).toContain('m9 12 2 2 4-4');

    setElementProps(el, { defaultOpen: true, type: 'default' });
    await flush();
    expect(el.querySelector('svg')).toBeNull();
  });

  it('withdraws formSubmit/formReset optical material under preference.contrast=more', () => {
    for (const proto of [formSubmit, formReset]) {
      const normal = runVisualFrame(
        formRoot,
        proto,
        { material: 'auto', variant: 'regular' },
        {
          'preference.reducedTransparency': 'no-preference',
          'preference.contrast': 'no-preference',
        }
      );
      const highContrast = runVisualFrame(
        formRoot,
        proto,
        { material: 'auto', variant: 'regular' },
        {
          'preference.reducedTransparency': 'no-preference',
          'preference.contrast': 'more',
        }
      );
      expect(normal.frames.at(-1)?.material?.candidates?.[0]?.intent).toBe('liquid-glass');
      expect(highContrast.frames.at(-1)?.material?.candidates ?? []).toEqual([]);
      normal.cleanup();
      highContrast.cleanup();
    }
  });

  it('activates transition-none on table-row and input-otp-slot under prefers-reduced-motion: reduce', async () => {
    stubMatchMedia({ '(prefers-reduced-motion: reduce)': true });

    const tbl = document.createElement(tableRoot.name);
    const row = document.createElement(tableRow.name);
    tbl.append(row);
    document.body.append(tbl);

    const otp = document.createElement(inputOtpRoot.name);
    const slot = document.createElement(inputOtpSlot.name);
    setElementProps(slot, { index: 0 });
    otp.append(slot);
    document.body.append(otp);

    await flush();

    expect((row.getAttribute('data-pui-style') ?? '').split(/\s+/)).toContain('transition-none');
    expect((slot.getAttribute('data-pui-style') ?? '').split(/\s+/)).toContain('transition-none');
  });

  it('requests tint: style-fill on prominent liquid-glass autocomplete-trigger', () => {
    const prominent = runVisualFrame(
      autocompleteRoot,
      autocompleteTrigger,
      { variant: 'prominent', material: 'auto' },
      {}
    );
    expect(prominent.frames.at(-1)?.material?.candidates?.[0]).toMatchObject({
      intent: 'liquid-glass',
      tint: 'style-fill',
    });
    prominent.cleanup();

    const regular = runVisualFrame(
      autocompleteRoot,
      autocompleteTrigger,
      { variant: 'regular', material: 'auto' },
      {}
    );
    const regularCandidate = regular.frames.at(-1)?.material?.candidates?.[0];
    expect(regularCandidate?.intent).toBe('liquid-glass');
    expect(
      regularCandidate && 'tint' in regularCandidate ? regularCandidate.tint : undefined
    ).toBeUndefined();
    regular.cleanup();
  });

  it('clears hovered state on navigation-menu-trigger when disabled becomes true', async () => {
    const root = document.createElement(navigationMenuRoot.name);
    const trigger = document.createElement(navigationMenuTrigger.name);
    setElementProps(trigger, { value: 'docs', disabled: false });
    trigger.textContent = 'Docs';
    root.append(trigger);
    document.body.append(root);
    await flush();

    trigger.dispatchEvent(new PointerEvent('pointerenter'));
    await flush();
    expect(trigger.getAttribute('data-pui-style') ?? '').toContain('bg-muted');

    setElementProps(trigger, { value: 'docs', disabled: true });
    await flush();
    setElementProps(trigger, { value: 'docs', disabled: false });
    await flush();
    expect(trigger.getAttribute('data-pui-style') ?? '').not.toContain('bg-muted');
  });

  it('uses pr-3 + pl-3/pl-8/pl-9 instead of px-3 so inset=true is never defeated on liquid-glass menus', async () => {
    const tokensOf = (el: HTMLElement) =>
      (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);

    const ddRoot = document.createElement(dropdownRoot.name);
    const ddContent = document.createElement(dropdownContent.name);
    const ddGroup = document.createElement(dropdownGroup.name);
    const ddItem = document.createElement(dropdownItem.name);
    const ddLabel = document.createElement(dropdownLabel.name);
    const ddCheckbox = document.createElement(dropdownCheckboxItem.name);
    setElementProps(ddRoot, { defaultOpen: true });
    setElementProps(ddItem, { value: 'a', inset: true });
    setElementProps(ddLabel, { inset: true });
    setElementProps(ddCheckbox, { value: 'b', inset: true });
    ddGroup.append(ddLabel, ddItem, ddCheckbox);
    ddContent.append(ddGroup);
    ddRoot.append(ddContent);

    const cmRoot = document.createElement(contextMenuRoot.name);
    const cmContent = document.createElement(contextMenuContent.name);
    const cmGroup = document.createElement(contextMenuGroup.name);
    const cmItem = document.createElement(contextMenuItem.name);
    const cmLabel = document.createElement(contextMenuLabel.name);
    setElementProps(cmRoot, { defaultOpen: true });
    setElementProps(cmItem, { value: 'c', inset: true });
    setElementProps(cmLabel, { inset: true });
    cmGroup.append(cmLabel, cmItem);
    cmContent.append(cmGroup);
    cmRoot.append(cmContent);

    const mbRoot = document.createElement(menubarRoot.name);
    const mbContent = document.createElement(menubarContent.name);
    const mbItem = document.createElement(menubarItem.name);
    setElementProps(mbItem, { value: 'd', inset: true });
    mbContent.append(mbItem);
    mbRoot.append(mbContent);

    document.body.append(ddRoot, cmRoot, mbRoot);
    await flush();

    for (const [el, insetToken] of [
      [ddItem, 'pl-9'],
      [ddLabel, 'pl-9'],
      [ddCheckbox, 'pl-9'],
      [cmLabel, 'pl-9'],
      [cmItem, 'pl-8'],
      [mbItem, 'pl-8'],
    ] as const) {
      const t = tokensOf(el);
      expect(t).toContain('pr-3');
      expect(t).toContain(insetToken);
      expect(t).not.toContain('px-3');
      expect(t).not.toContain('pl-3');
    }

    setElementProps(ddItem, { value: 'a', inset: false });
    setElementProps(cmItem, { value: 'c', inset: false });
    setElementProps(mbItem, { value: 'd', inset: false });
    await flush();

    for (const [el, insetToken] of [
      [ddItem, 'pl-9'],
      [cmItem, 'pl-8'],
      [mbItem, 'pl-8'],
    ] as const) {
      const t = tokensOf(el);
      expect(t).toContain('pr-3');
      expect(t).toContain('pl-3');
      expect(t).not.toContain(insetToken);
      expect(t).not.toContain('px-3');
    }
  });
});
