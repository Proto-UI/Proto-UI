import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { createRuntimeSession } from '@proto.ui/runtime';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import {
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { fieldRoot } from '../src/field';
import { inputOtpControl, inputOtpInput, inputOtpRoot } from '../src/input-otp';
import { toggleGroupItem, toggleGroupRoot } from '../src/toggle-group';
import { toolbarButton, toolbarRoot } from '../src/toolbar';

for (const proto of [
  fieldRoot,
  inputOtpRoot,
  inputOtpInput,
  inputOtpControl,
  toggleGroupRoot,
  toggleGroupItem,
  toolbarRoot,
  toolbarButton,
]) {
  AdaptToWebComponent(proto as any);
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('prototypes/base wave-5: input-otp, toggle-group & toolbar regressions', () => {
  it('inputOtpRoot.resetValue does not throw if a value observer synchronously unmounts the root', async () => {
    const root = document.createElement('base-input-otp-root') as any;
    const input = document.createElement('base-input-otp-input') as any;
    setElementProps(root, { defaultValue: '' });
    root.append(input);
    document.body.appendChild(root);
    await flush();

    root.getExposes().requestValue('123456');
    await flush();
    expect(root.getExposes().value.get()).toBe('123456');

    const unsub = root.getExposes().value.subscribe((e: any) => {
      if (e.type === 'next' && e.next === '') {
        root.remove();
      }
    });
    try {
      expect(() => root.getExposes().resetValue()).not.toThrow();
    } finally {
      unsub?.();
    }
  });

  it('inputOtpControl blur does not throw CONTEXT_DISCONNECTED when a focused observer unmounts the root', async () => {
    const field = document.createElement('base-field-root') as any;
    const root = document.createElement('base-input-otp-root') as any;
    const control = document.createElement('base-input-otp-control') as any;
    root.append(control);
    field.append(root);
    document.body.appendChild(field);
    await flush();

    const nativeInput = control.querySelector('input') ?? control;
    nativeInput.focus();
    await flush();
    expect(root.getExposes().focused.get()).toBe(true);

    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      errors.push(event.error ?? event.message);
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    const unsub = root.getExposes().focused.subscribe((e: any) => {
      if (e.type === 'next' && e.next === false) {
        root.remove();
      }
    });
    try {
      expect(() => {
        nativeInput.blur();
        nativeInput.dispatchEvent(new FocusEvent('blur', { bubbles: false }));
      }).not.toThrow();
      await flush();
      expect(errors).toEqual([]);
    } finally {
      unsub?.();
      window.removeEventListener('error', onError);
    }
  });

  it('toggleGroupRoot publishes outer valueChange atomically before queued nested reentry and clones emitted values', async () => {
    const root = document.createElement('base-toggle-group-root') as any;
    const itemA = document.createElement('base-toggle-group-item') as any;
    const itemB = document.createElement('base-toggle-group-item') as any;
    setElementProps(root, { multiple: true });
    setElementProps(itemA, { value: 'a' });
    setElementProps(itemB, { value: 'b' });
    root.append(itemA, itemB);
    document.body.appendChild(root);
    await flush();

    const payloads: string[][] = [];
    root.addEventListener(
      'valueChange',
      (e: CustomEvent<{ readonly value: readonly string[] }>) => {
        payloads.push([...e.detail.value]);
        // 0.4 event payloads are frozen snapshots; callers cannot mutate owner state.
        expect(Object.isFrozen(e.detail.value)).toBe(true);
      }
    );

    let triggered = false;
    const unsub = itemA.getExposes().active.subscribe((e: any) => {
      if (e.type === 'next' && e.next === true && !triggered) {
        triggered = true;
        root.getExposes().requestToggle('b');
      }
    });

    try {
      expect(root.getExposes().requestToggle('a')).toBe(true);
      await flush();
      // Pure 0.4 atomic contract: outer 'a' publishes its valueChange before the
      // reentrant requestToggle('b') queued during context notification runs.
      expect(payloads).toEqual([['a'], ['a', 'b']]);
      expect(root.getExposes().getValue()).toEqual(['a', 'b']);
    } finally {
      unsub?.();
    }
  });

  it('toggleGroupRoot places initial roving tab stop on the selected non-first item', async () => {
    const root = document.createElement('base-toggle-group-root') as any;
    const itemA = document.createElement('base-toggle-group-item') as any;
    const itemB = document.createElement('base-toggle-group-item') as any;
    setElementProps(root, { defaultValue: ['b'] });
    setElementProps(itemA, { value: 'a' });
    setElementProps(itemB, { value: 'b' });
    root.append(itemA, itemB);
    document.body.appendChild(root);
    await flush();

    expect(itemB.getExposes().active.get()).toBe(true);
    expect(itemB.tabIndex).toBe(0);
    expect(itemA.tabIndex).toBe(-1);
  });

  it('toggleGroupItem and toolbarButton sync initial state in onCreated before mount', async () => {
    const makePair = (
      rootProto: any,
      childProto: any,
      rootProps: Record<string, unknown>,
      childProps: Record<string, unknown>
    ) => {
      const rootToken = new EventTarget();
      const childToken = new EventTarget();
      const protos = new Map<object, any>([
        [rootToken, rootProto],
        [childToken, childProto],
      ]);
      const getParent = (inst: object) => (inst === childToken ? rootToken : null);
      let childExposes: any = {};
      const makeHost = (token: EventTarget, rawProps: Record<string, unknown>) => ({
        prototypeName: protos.get(token).name,
        getRawProps: () => rawProps,
        commit(_children: unknown, signal?: { done(): void }) {
          signal?.done();
        },
        schedule: (task: () => void) => task(),
        onRuntimeReady(wiring: any) {
          wiring.attach('event', [
            [EVENT_ROOT_TARGET_CAP, () => token],
            [EVENT_GLOBAL_TARGET_CAP, () => rootToken],
          ]);
          wiring.attach('context', [
            [CONTEXT_INSTANCE_TOKEN_CAP, token],
            [CONTEXT_PARENT_CAP, getParent],
          ]);
          wiring.attach('anatomy', [
            [ANATOMY_INSTANCE_TOKEN_CAP, token],
            [ANATOMY_PARENT_CAP, getParent],
            [ANATOMY_GET_PROTO_CAP, (inst: object) => protos.get(inst) ?? null],
          ]);
          wiring.attach('as-trigger', [
            [AS_TRIGGER_INSTANCE_CAP, token],
            [AS_TRIGGER_PARENT_CAP, getParent],
            [AS_TRIGGER_GET_PROTO_CAP, (inst: object) => protos.get(inst) ?? null],
          ]);
          if (token === childToken) {
            wiring.attach('expose-state', [
              [EXPOSES_RECORD_SINK_CAP, (next: any) => (childExposes = next)],
            ]);
          }
        },
      });
      const rootSession = createRuntimeSession(rootProto, makeHost(rootToken, rootProps));
      const childSession = createRuntimeSession(childProto, makeHost(childToken, childProps));
      return { rootSession, childSession, getExposes: () => childExposes };
    };

    const tg = makePair(
      toggleGroupRoot,
      toggleGroupItem,
      { defaultValue: ['a'], disabled: true },
      { value: 'a' }
    );
    const tb = makePair(toolbarRoot, toolbarButton, { disabled: true }, { value: 'save' });
    try {
      expect(tg.getExposes().disabled.get()).toBe(true);
      expect(tg.getExposes().active.get()).toBe(true);
      expect(tb.getExposes().disabled.get()).toBe(true);
    } finally {
      await tb.childSession.dispose();
      await tb.rootSession.dispose();
      await tg.childSession.dispose();
      await tg.rootSession.dispose();
    }
  });
});
