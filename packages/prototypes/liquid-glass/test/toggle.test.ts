import { describe, expect, it, vi } from 'vitest';
import { createRuntimeSession } from '@proto.ui/runtime';
import type { TemplateChildren } from '@proto.ui/core';
import { commitChildren } from '@proto.ui/adapter-web-component';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import {
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';
import { EXPOSE_STATE_SET_EXPOSES_CAP } from '@proto.ui/module-expose-state';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { A11Y_PROJECT_CAP, createWebA11yProjector } from '@proto.ui/module-a11y';
import {
  EFFECTS_CAP,
  VISUAL_FEEDBACK_SINK_CAP,
  type VisualFeedbackFrame,
} from '@proto.ui/module-feedback';
import { collectProtoStyleTokens } from '../../../cli/src/services/prototype-style-tokens';
import {
  renderProtoStyleTokenCss,
  renderProtoShadowStyleTokenCss,
} from '../../../cli/src/services/proto-style-css';
import path from 'node:path';
import toggle from '../src/toggle';
import { THEME } from '../src/theme';
import {
  colorContrast,
  resolvePaletteColor,
  resolveMaterialStyle,
} from '../../../adapters/base/src/material/style';
import { createWebMaterialSink } from '../../../adapters/base/src/material/sink';
import { renderThemeCss } from '../src/theme';

async function fixture(
  initial: Record<string, unknown> = {},
  visual = true,
  content: Node[] = [],
  labelledBy?: string
) {
  let props = initial,
    exposes: Record<string, any> = {};
  const frames: VisualFeedbackFrame[] = [],
    events: Array<{ key: string; payload: unknown }> = [],
    a11y: any[] = [];
  let tokens: string[] = [];
  const root = new EventTarget(),
    host = document.createElement('button'),
    global = new EventTarget(),
    release = vi.fn();
  if (labelledBy) host.setAttribute('aria-labelledby', labelledBy);
  const projectA11y = createWebA11yProjector(host);
  const commits: TemplateChildren[] = [];
  const session = createRuntimeSession(toggle, {
    prototypeName: toggle.name,
    getRawProps: () => props,
    schedule: (fn) => fn(),
    scheduleDelay(duration, task) {
      const id = setTimeout(task, duration);
      return { cancel: () => clearTimeout(id) };
    },
    commit(children, signal) {
      commits.push(children);
      commitChildren(host, children, { slotPool: content });
      signal?.done();
    },
    onRuntimeReady(w) {
      w.attach('event', [
        [EVENT_ROOT_TARGET_CAP, () => root],
        [EVENT_GLOBAL_TARGET_CAP, () => global],
      ]);
      w.attach('as-trigger', [
        [AS_TRIGGER_INSTANCE_CAP, root],
        [AS_TRIGGER_PARENT_CAP, () => null],
        [AS_TRIGGER_GET_PROTO_CAP, () => null],
      ]);
      w.attach('expose-state', [
        [
          EXPOSE_STATE_SET_EXPOSES_CAP,
          (next: Record<string, any>) => {
            exposes = next;
          },
        ],
      ]);
      w.attach('expose-event', [
        [EXPOSE_EVENT_SINK_CAP, (key: string, payload: unknown) => events.push({ key, payload })],
      ]);
      w.attach('a11y', [
        [
          A11Y_PROJECT_CAP,
          Object.assign((next: Parameters<typeof projectA11y>[0]) => {
            a11y.push(next);
            projectA11y(next);
          }, projectA11y),
        ],
      ]);
      w.attach('feedback', [
        [
          EFFECTS_CAP,
          {
            queueStyle: (style: any) => {
              tokens = [...style.tokens];
            },
            requestFlush() {},
          },
        ],
      ]);
      if (visual)
        w.attach('feedback', [
          [
            VISUAL_FEEDBACK_SINK_CAP,
            { commit: (frame: VisualFeedbackFrame) => frames.push(frame), release },
          ],
        ]);
    },
  });
  await session.mount();
  return {
    root,
    host,
    commits,
    global,
    frames,
    events,
    a11y,
    release,
    session,
    tokens: () => frames.at(-1)?.style.tokens ?? tokens,
    state: () => exposes,
    update(next: Record<string, unknown>) {
      props = next;
      session.controller.applyRawProps(next);
    },
    fire(event: string) {
      root.dispatchEvent(new CustomEvent(event));
    },
  };
}
const candidate = (phase: 'rest' | 'pressed', active = false) => ({
  intent: 'liquid-glass',
  variant: 'regular',
  ...(active ? { tint: 'style-fill' } : {}),
  deformation: { kind: 'press', phase, contact: 'pointer' },
});

describe('Liquid Toggle shared semantic and material projection', () => {
  it.each(['text', 'icon-only'] as const)(
    'renders a stable decorative check for %s content without changing its name or Base semantics',
    async (kind) => {
      const content =
        kind === 'text' ? document.createTextNode('Pin') : document.createElement('span');
      if (content instanceof HTMLElement) {
        content.setAttribute('aria-hidden', 'true');
        content.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
      }
      const label = document.createElement('span');
      label.id = 'toggle-icon-name';
      label.textContent = 'Pin';
      document.body.append(label);
      const f = await fixture(
        { active: false },
        true,
        [content],
        kind === 'icon-only' ? 'toggle-icon-name' : undefined
      );
      const marker = () => f.host.lastElementChild?.querySelector('svg');
      const tree = () => JSON.parse(JSON.stringify(f.commits.at(-1)));
      const initialTree = tree();
      const assertNameAndSemantics = (active: boolean) => {
        expect(f.host.getAttribute('role')).toBe('button');
        expect(f.host.getAttribute('aria-pressed')).toBe(String(active));
        expect(f.host.getAttribute('aria-label')).toBeNull();
        expect(f.host.getAttribute('aria-labelledby')).toBe(
          kind === 'icon-only' ? 'toggle-icon-name' : null
        );
        if (kind === 'icon-only')
          expect(
            document.getElementById(f.host.getAttribute('aria-labelledby')!)?.textContent
          ).toBe('Pin');
        expect(f.host.textContent).toBe(kind === 'text' ? 'Pin' : '');
        expect(f.host.contains(content)).toBe(true);
        expect(f.a11y.at(-1).name).toEqual({ kind: 'content' });
        expect(marker()?.getAttribute('aria-hidden')).toBe('true');
        expect(marker()?.getAttribute('stroke')).toBe('currentColor');
        expect(marker()?.querySelector('path')).not.toBeNull();
        expect(marker()?.querySelector('title, text, a, foreignObject')).toBeNull();
        expect(f.host.querySelector('[tabindex], input, select, textarea, a, button')).toBeNull();
        expect(marker()?.parentElement?.getAttribute('data-pui-style')).toContain(
          'pointer-events-none'
        );
        expect(marker()?.parentElement?.getAttribute('data-pui-style')).toContain('size-3');
        const leadingReserve = f.host.firstElementChild;
        expect(leadingReserve?.tagName).toBe('SPAN');
        expect(leadingReserve?.textContent).toBe('');
        expect(leadingReserve?.getAttribute('data-pui-style')).toBe(
          'pointer-events-none size-3 shrink-0'
        );
      };
      try {
        expect(marker()?.getAttribute('opacity')).toBe('0');
        assertNameAndSemantics(false);
        f.fire('press.commit');
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(marker()?.getAttribute('opacity')).toBe('0');
        expect(tree()).toEqual(initialTree);
        f.update({ active: true });
        await vi.waitFor(() => expect(marker()?.getAttribute('opacity')).toBe('1'));
        assertNameAndSemantics(true);
        const selectedTree = tree();
        selectedTree[2].children.props.opacity = 0;
        expect(selectedTree).toEqual(initialTree);
        f.global.dispatchEvent(new CustomEvent('key.down'));
        f.fire('host:focus');
        expect(f.tokens()).toEqual(
          expect.arrayContaining(['ring-2', 'forced-colors-focus-outline'])
        );
        f.fire('pointer.down');
        f.fire('pointer.cancel');
        expect(marker()?.getAttribute('opacity')).toBe('1');
        f.update({ active: true, disabled: true });
        expect(marker()?.getAttribute('opacity')).toBe('1');
        expect(f.host.getAttribute('aria-disabled')).toBe('true');
        assertNameAndSemantics(true);
        f.update({ active: false });
        await vi.waitFor(() => expect(marker()?.getAttribute('opacity')).toBe('0'));
        expect(tree()).toEqual(initialTree);
        assertNameAndSemantics(false);
      } finally {
        await f.session.unmount();
        label.remove();
      }
    }
  );

  it('retains controlled rejection until a later owner update', async () => {
    const f = await fixture({ active: false });
    f.fire('press.commit');
    expect(f.events).toEqual([{ key: 'activeChange', payload: { active: true } }]);
    expect(f.state().active.get()).toBe(false);
    f.update({ active: false });
    expect(f.state().active.get()).toBe(false);
    f.update({ active: true });
    expect(f.state().active.get()).toBe(true);
    expect(f.frames.at(-1)?.material.candidates).toEqual([
      { intent: 'liquid-glass', variant: 'regular', tint: 'style-fill' },
    ]);
    f.update({});
    f.fire('press.commit');
    expect(f.state().active.get()).toBe(false);
    await f.session.unmount();
  });
});
