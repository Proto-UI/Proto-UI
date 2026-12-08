// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { HOST_ELEMENT_CAP } from '@proto.ui/core';
import { CapsVault, SYS_CAP } from '@proto.ui/module-base';
import { HIT_PARTICIPATION_HOST_BRIDGE_CAP } from '../src/caps';
import { HitParticipationModuleImpl } from '../src/impl';
import { createWebHitParticipationHostBridge } from '../src/web/host-bridge';

afterEach(() => {
  document.body.replaceChildren();
});

describe('HitParticipation external style preservation and terminal unmount guard', () => {
  it('preserves host-author inline pointer-events written during participating mode', () => {
    const target = document.createElement('div');
    target.style.pointerEvents = 'auto';
    document.body.append(target);

    const bridge = createWebHitParticipationHostBridge();

    // 1. Participating mode projects nothing onto inline style.
    bridge.sync({
      config: { mode: 'participating', debugLabel: 'test' },
      regions: [{ target, role: 'self', mode: 'participating' }],
    });
    expect(target.style.pointerEvents).toBe('auto');

    // 2. Host author updates inline pointer-events while participating.
    target.style.pointerEvents = 'all';

    // 3. Switching to disabled must snapshot 'all' (not keep stale 'auto').
    bridge.sync({
      config: { mode: 'disabled', debugLabel: 'test' },
      regions: [{ target, role: 'self', mode: 'disabled' }],
    });
    expect(target.style.pointerEvents).toBe('none');

    // 4. Returning to participating restores the host author's 'all'.
    bridge.sync({
      config: { mode: 'participating', debugLabel: 'test' },
      regions: [{ target, role: 'self', mode: 'participating' }],
    });
    expect(target.style.pointerEvents).toBe('all');

    // Clean up bridge ownership.
    bridge.sync({ config: { mode: 'participating' }, regions: [] });
    expect(target.style.pointerEvents).toBe('all');
  });

  it('blocks post-unmount syncHostBridge resurrection via saved region disposer or caps epoch', () => {
    const host = document.createElement('div');
    const region = document.createElement('div');
    document.body.append(host, region);

    const caps = new CapsVault();
    caps.attachBase([[SYS_CAP, { ensureSetup() {} } as any]]);
    caps.attach([
      [HOST_ELEMENT_CAP, host],
      [HIT_PARTICIPATION_HOST_BRIDGE_CAP, createWebHitParticipationHostBridge()],
    ]);

    const impl = new HitParticipationModuleImpl(caps, 'hit-unmount-test');
    impl.configure({ mode: 'disabled' });
    const off = impl.registerRegion(region, { role: 'content' });
    impl.onMountPhase('mounted', 1);
    expect(host.style.pointerEvents).toBe('none');
    expect(region.style.pointerEvents).toBe('none');

    // Terminal unmount without prior detached phase must keep bridge permanently clear.
    impl.onProtoPhase('unmounted');
    expect(host.style.pointerEvents).toBe('');
    expect(region.style.pointerEvents).toBe('');

    // Calling saved region disposer or bumping caps epoch must NOT re-apply pointer-events: none.
    off();
    caps.attach([[HOST_ELEMENT_CAP, host]]);
    expect(host.style.pointerEvents).toBe('');
    expect(region.style.pointerEvents).toBe('');
  });
});
