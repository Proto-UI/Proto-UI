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
import toggle from '../src/toggle';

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
describe('Liquid Toggle shared semantic and material projection', () => {
  it('adds nothing to its content: only the fill says that it is on', async () => {
    const f = await fixture({ active: false }, true, [document.createTextNode('Pin')]);
    expect(f.tokens()).toContain('bg-secondary');
    f.update({ active: true });
    expect(f.tokens()).toContain('bg-primary');
    expect(f.host.innerHTML).toBe('Pin');
    expect(f.host.getAttribute('aria-pressed')).toBe('true');
    expect(f.a11y.at(-1).name).toEqual({ kind: 'content' });
    f.update({ active: true, disabled: true });
    expect(f.host.getAttribute('aria-disabled')).toBe('true');
    await f.session.unmount();
  });

  it.each([false, true])(
    'returns from press.commit with matching label and glass for defaultActive=%s',
    async (defaultActive) => {
      const f = await fixture({ defaultActive });
      f.fire('press.commit');
      const { style, material } = f.frames.at(-1)!;
      const role = defaultActive ? 'secondary' : 'primary';
      expect(style.tokens).toContain(`bg-${role}`);
      expect(style.tokens).toContain(`text-${role}-foreground`);
      expect(material.candidates).toEqual([
        {
          intent: 'liquid-glass',
          variant: 'regular',
          ...(defaultActive ? {} : { tint: 'style-fill' }),
        },
      ]);
      await f.session.unmount();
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
