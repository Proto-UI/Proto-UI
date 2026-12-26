import { expect, it } from 'vitest';
import { createRuntimeSession } from '@proto.ui/runtime';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
} from '@proto.ui/module-anatomy';
import {
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { A11Y_PROJECT_CAP, createWebA11yProjector } from '@proto.ui/module-a11y';
import {
  FOCUS_IS_NATIVELY_FOCUSABLE_CAP,
  FOCUS_REQUEST_FOCUS_CAP,
  FOCUS_ROOT_TARGET_CAP,
  FOCUS_SET_FOCUSABLE_CAP,
} from '@proto.ui/module-focus';
import { formReset, formRoot, formSubmit } from '../src/form';

function runtimeHarness() {
  const parents = new Map<object, object | null>();
  const protos = new Map<object, any>();

  function make(
    proto: any,
    options: { props?: Record<string, unknown>; parent?: object | null } = {}
  ) {
    const host = document.createElement('div');
    const token = host;
    parents.set(token, options.parent ?? null);
    protos.set(token, proto);
    const props = options.props ?? {};
    let exposes: Record<string, any> = {};
    const events: Array<{ name: string; payload: unknown }> = [];
    const focusable: Array<{ target: Element; enabled: boolean; programmatic?: boolean }> = [];
    const focusRequests: Array<{ target: Element; options: unknown; kind: string }> = [];
    const projectA11y = createWebA11yProjector(host);
    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => props,
      schedule: (task) => task(),
      commit: (_children, signal) => signal?.done(),
      onRuntimeReady(wiring) {
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, token],
          [ANATOMY_PARENT_CAP, (item: object) => parents.get(item) ?? null],
          [ANATOMY_GET_PROTO_CAP, (item: object) => protos.get(item) ?? null],
          [ANATOMY_ROOT_TARGET_CAP, (item: object) => item],
        ]);
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, token],
          [CONTEXT_PARENT_CAP, (item: object) => parents.get(item) ?? null],
        ]);
        wiring.attach('event', [
          [EVENT_ROOT_TARGET_CAP, () => token],
          [EVENT_GLOBAL_TARGET_CAP, () => token],
        ]);
        wiring.attach('as-trigger', [
          [AS_TRIGGER_INSTANCE_CAP, token],
          [AS_TRIGGER_PARENT_CAP, (item: object) => parents.get(item) ?? null],
          [AS_TRIGGER_GET_PROTO_CAP, (item: object) => protos.get(item) ?? null],
        ]);
        wiring.attach('expose-state', [
          [
            EXPOSES_RECORD_SINK_CAP,
            (next: Record<string, any>) => {
              exposes = next;
            },
          ],
        ]);
        wiring.attach('expose-event', [
          [
            EXPOSE_EVENT_SINK_CAP,
            (name: string, payload: unknown) => events.push({ name, payload }),
          ],
        ]);
        wiring.attach('a11y', [
          [
            A11Y_PROJECT_CAP,
            Object.assign(
              (next: Parameters<typeof projectA11y>[0]) => projectA11y(next),
              projectA11y
            ),
          ],
        ]);
        wiring.attach('focus', [
          [FOCUS_ROOT_TARGET_CAP, () => token],
          [FOCUS_IS_NATIVELY_FOCUSABLE_CAP, () => false],
          [
            FOCUS_SET_FOCUSABLE_CAP,
            (target: Element, enabled: boolean, opts?: { programmatic?: boolean }) =>
              focusable.push({ target, enabled, programmatic: opts?.programmatic }),
          ],
          [
            FOCUS_REQUEST_FOCUS_CAP,
            (target: Element, options: unknown, kind: string) => {
              focusRequests.push({ target, options, kind });
              return true;
            },
          ],
        ]);
      },
    });
    return {
      host,
      token,
      session,
      get exposes() {
        return exposes;
      },
      events,
      focusable,
      focusRequests,
    };
  }

  return { make, parents };
}

it('refreshes disabled FormRoot context on mount for reparented Submit and Reset actions', async () => {
  const { make, parents } = runtimeHarness();
  const enabled = make(formRoot, { props: { disabled: false } });
  const disabled = make(formRoot, { props: { disabled: true } });
  await enabled.session.mount();
  await disabled.session.mount();

  const submit = make(formSubmit, { parent: enabled.token });
  const reset = make(formReset, { parent: enabled.token });
  expect(submit.exposes.disabled.get()).toBe(false);
  expect(reset.exposes.disabled.get()).toBe(false);

  parents.set(submit.token, disabled.token);
  parents.set(reset.token, disabled.token);
  await Promise.all([submit.session.mount(), reset.session.mount()]);

  // No context update, props write, or controller update follows the mount.
  for (const action of [submit, reset]) {
    expect(action.exposes.disabled.get()).toBe(true);
    expect(action.host.getAttribute('aria-disabled')).toBe('true');
    expect(action.focusable.at(-1)?.enabled).toBe(false);
    action.exposes.focusSelf({ reason: 'keyboard' });
    expect(action.focusRequests).toEqual([]);
  }

  reset.host.dispatchEvent(new Event('press.commit'));
  submit.host.dispatchEvent(new Event('press.commit'));
  expect(
    disabled.events.filter((event) => event.name === 'reset' || event.name === 'submit')
  ).toEqual([]);
  expect(
    enabled.events.filter((event) => event.name === 'reset' || event.name === 'submit')
  ).toEqual([]);

  await Promise.all([
    submit.session.dispose(),
    reset.session.dispose(),
    disabled.session.dispose(),
    enabled.session.dispose(),
  ]);
});
