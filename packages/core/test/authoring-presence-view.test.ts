import { describe, expect, it, vi } from 'vitest';
import {
  definePrototype,
  type PresenceOwnerHandle,
  type PresenceSample,
  type PresenceViewHandle,
} from '@proto.ui/core/authoring';
import type { PresencePresentationDeclaration } from '@proto.ui/core';
import { createTestHarness, overlayFacade } from './helpers/authoring-harness';

describe('0.4 view.presence handle', () => {
  it('requires both mount and release, and rejects releases from retired views', () => {
    const phases: string[] = [];
    const harness = createTestHarness();
    const proto = definePrototype({
      name: 'prepared-presence',
      setup(def) {
        const presence = def.view.presence({
          present: true,
          mode: 'transition',
          duration: -1,
          onSample: def.action('sample', (_run, sample: PresenceSample) => {
            phases.push(sample.phase);
          }),
        });
        presence.configure({ coldEntryPreparation: true });
        def.expose.value('presence', presence);
        return (r) => r.slot();
      },
    });
    const mounted = harness.mount(proto, false);
    const { controls } = harness.exposes.get('presence') as PresenceViewHandle;
    const release = controls.capturePreparation();
    expect(release).toBeTypeOf('function');
    release?.();
    expect(phases).toEqual(['preparing']);
    mounted.remount();
    expect(phases).toEqual(['preparing', 'present']);
    expect(controls.capturePreparation()).toBeNull();
    mounted.unmount();
    mounted.remount();
    const retired = controls.capturePreparation();
    expect(retired).toBeTypeOf('function');
    mounted.unmount();
    mounted.remount();
    retired?.();
    expect(phases.at(-1)).toBe('preparing');
    controls.capturePreparation()?.();
    expect(phases.at(-1)).toBe('present');
    mounted.dispose();
    expect(controls.capturePreparation()).toBeNull();
  });

  it('drives phase samples, controls, configure and setPresent without changing phase', () => {
    const samples: PresenceSample[] = [];
    const harness = createTestHarness();
    const proto = definePrototype({
      name: 'presence-handle',
      setup(def) {
        const onSample = def.action<[PresenceSample], void>('onSample', (_run, sample) => {
          samples.push(sample);
        });
        const presence = def.view.presence({ present: true, mode: 'immediate', onSample });
        def.expose.value('presence', presence);
        return (r) => r.slot();
      },
    });
    const mounted = harness.mount(proto);
    const presence = harness.exposes.get('presence') as PresenceViewHandle;
    expect(samples.map((sample) => sample.phase)).toEqual(['present']);
    expect(harness.presentChanges).toEqual([true]);
    // setPresent releases the runtime view without changing the phase.
    presence.setPresent(false);
    expect(harness.presentChanges).toEqual([true, false]);
    expect(samples.map((sample) => sample.phase)).toEqual(['present']);
    presence.controls.leave();
    expect(samples.map((sample) => sample.phase)).toEqual(['present', 'absent']);
    // The layer owns lifecycle now: a phase change no longer writes setPresent.
    expect(harness.presentChanges).toEqual([true, false]);
    presence.controls.enter();
    expect(samples.map((sample) => sample.phase)).toEqual(['present', 'absent', 'present']);
    presence.controls.complete();
    expect(samples.at(-1)?.phase).toBe('present');
    presence.configure({ duration: 12 });
    mounted.dispose();
    expect(() => presence.configure({ duration: 12 })).toThrow(
      '[Authoring] view.presence configure after dispose'
    );
  });

  it('offers a fallback owner with publish, settle and isCurrent', () => {
    const requests: unknown[] = [];
    const harness = createTestHarness();
    const proto = definePrototype({
      name: 'presence-owner',
      setup(def) {
        const presence = def.view.presence({ present: false, mode: 'immediate' });
        const owner = presence.owner();
        def.expose.value('owner', owner);
        owner.onCompletionRequest((request) => requests.push(request));
        return (r) => r.slot();
      },
    });
    harness.mount(proto);
    const owner = harness.exposes.get('owner') as PresenceOwnerHandle;
    expect(owner.ref).toBeDefined();
    owner.publish({
      revision: 1,
      phase: 'entering',
      attempt: { ownerEpoch: 1, phaseAttempt: 1 },
      completion: 'timer',
      durationMs: 10,
      timeoutMs: null,
    });
    owner.settle('finished');
    expect(requests).toHaveLength(1);
    const receipt = (requests[0] as { receipt: Parameters<PresenceOwnerHandle['isCurrent']>[0] })
      .receipt;
    expect(owner.isCurrent(receipt)).toBe(true);
    expect(() =>
      owner.publish({
        revision: 1,
        phase: 'entering',
        attempt: { ownerEpoch: 1, phaseAttempt: 1 },
        completion: 'timer',
        durationMs: 10,
        timeoutMs: null,
      })
    ).toThrow(/revision must increase/);
  });

  it('delegates to a feedback presence owner and style presence when declared', () => {
    const publish = vi.fn();
    const settle = vi.fn();
    const isCurrent = vi.fn(() => true);
    const ref = Object.freeze({});
    const writer = Object.freeze({});
    const style = vi.fn(() => () => undefined);
    const harness = createTestHarness({
      feedbackPresence: {
        owner: () => ({
          ref,
          writer,
          onCompletionRequest: () => undefined,
        }),
      },
      feedbackPresenceRuntime: { publish, settle, isCurrent },
      stylePresence: style,
    });
    const proto = definePrototype({
      name: 'presence-feedback',
      setup(def) {
        const presence = def.view.presence({
          present: false,
          mode: 'immediate',
          easing: [0.2, 0, 0, 1],
          closed: { opacity: 0 },
          entered: { opacity: 1 },
        });
        const owner = presence.owner();
        expect(owner.ref).toBe(ref);
        def.expose.value('owner', owner);
        return (r) => r.slot();
      },
    });
    harness.mount(proto);
    const owner = harness.exposes.get('owner') as PresenceOwnerHandle;
    owner.publish({
      revision: 1,
      phase: 'entering',
      attempt: { ownerEpoch: 1, phaseAttempt: 1 },
      completion: 'timer',
      durationMs: 10,
      timeoutMs: null,
    });
    owner.settle('finished');
    expect(owner.isCurrent({} as never)).toBe(true);
    expect(publish).toHaveBeenCalledWith(
      writer,
      expect.objectContaining({ revision: 1, owner: ref })
    );
    expect(settle).toHaveBeenCalledWith(writer, 'finished');
    expect(isCurrent).toHaveBeenCalled();
    expect(style).toHaveBeenCalledTimes(1);
  });

  it('resolves the overlay presence declaration once and rebinds style on setup configure', () => {
    const ref = Object.freeze({});
    const writer = Object.freeze({});
    const dispose = vi.fn();
    const owner = vi.fn(() => ({
      ref,
      writer,
      onCompletionRequest: () => undefined,
    }));
    const style = vi.fn((_presentation: unknown) => dispose);
    const harness = createTestHarness({
      facades: { overlay: overlayFacade({}) },
      feedbackPresence: { owner },
      feedbackPresenceRuntime: { publish: vi.fn(), settle: vi.fn(), isCurrent: vi.fn() },
      stylePresence: style,
    });
    const proto = definePrototype({
      name: 'presence-overlay-configure',
      setup(def) {
        const presence = def.view.presence({
          present: false,
          mode: 'immediate',
          easing: [0.2, 0, 0, 1],
          closed: { opacity: 0 },
          entered: { opacity: 1 },
        });
        presence.configure({ duration: 30 });
        def.expose.value('presence', presence);
        return (r) => r.slot();
      },
    });
    harness.mount(proto);
    const presence = harness.exposes.get('presence') as PresenceViewHandle;
    expect(owner).toHaveBeenCalledTimes(1);
    expect(presence.owner().ref).toBe(ref);
    expect(style).toHaveBeenCalledTimes(2);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(style.mock.calls.at(-1)?.[0]).toMatchObject({
      owner: ref,
      closed: { opacity: 0 },
      entered: { opacity: 1 },
      easing: [0.2, 0, 0, 1],
    });
  });

  it('picks the translation of an end by a handle, also after it changes', () => {
    const style = vi.fn((_presentation: PresencePresentationDeclaration) => () => undefined);
    const harness = createTestHarness({
      feedbackPresence: { owner: () => ({ ref: {}, writer: {}, onCompletionRequest: () => {} }) },
      feedbackPresenceRuntime: { publish: vi.fn(), settle: vi.fn(), isCurrent: vi.fn() },
      stylePresence: style as never,
    });
    const place = { px: 0, rootText: 0, ownBox: 0 };
    const beyond = { px: 0, rootText: 0, ownBox: 1 };
    const cases = { bottom: [place, beyond], right: [beyond, place] } as const;
    const proto = definePrototype({
      name: 'presence-side',
      setup(def) {
        const side = def.state.define<string>('side', { initialize: () => 'bottom' });
        def.expose.method(
          'turn',
          def.action<[string], void>('turn', (run, to) => run.set(side, to))
        );
        def.view.presence({
          present: false,
          mode: 'immediate',
          closed: { translate: { source: side, cases } },
          entered: { translate: [place, place] },
        });
        return (r) => r.slot();
      },
    });
    harness.mount(proto);
    const { closed, entered } = style.mock.calls.at(-1)![0];
    expect(entered.translate).toEqual([place, place]);
    const translate = closed.translate as Exclude<typeof closed.translate, readonly unknown[]>;
    expect(translate).toMatchObject({ cases });
    expect(translate!.source.get()).toBe('bottom');
    (harness.exposes.get('turn') as (side: string) => void)('right');
    expect(translate!.source.get()).toBe('right');
  });
});
