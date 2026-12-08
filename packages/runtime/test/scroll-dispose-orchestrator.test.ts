import { describe, expect, it, vi } from 'vitest';
import type { ExecPhase } from '@proto.ui/module-base';
import { AnatomyModuleDef } from '@proto.ui/module-anatomy';
import { ContextModuleDef } from '@proto.ui/module-context';
import { ExposeModuleDef } from '@proto.ui/module-expose';
import {
  SCROLL_SURFACE_HOST_CAP,
  ScrollModuleDef,
  type ScrollFacade,
} from '@proto.ui/module-scroll';
import { StateModuleDef } from '@proto.ui/module-state';
import { RuntimeModuleOrchestrator } from '../src/orchestrator/module-orchestrator';

function mountScrollOrchestrator() {
  let phase: ExecPhase = 'setup';
  const hub = new RuntimeModuleOrchestrator(
    { prototypeName: 'pr2297-scroll-dispose', getPhase: () => phase },
    [StateModuleDef, ExposeModuleDef, AnatomyModuleDef, ContextModuleDef, ScrollModuleDef]
  );
  const scrollFacade = hub.getFacades().scroll as ScrollFacade;
  const surface = scrollFacade.getSurface();

  const leaseDispose = vi.fn();
  const attach = vi.fn(() => ({
    update() {},
    request() {},
    dispose: leaseDispose,
  }));
  hub
    .getWiring()
    .attach('scroll', [
      [SCROLL_SURFACE_HOST_CAP, { support: { system: true, composed: true }, attach }],
    ]);

  phase = 'callback';
  hub.setInstancePhase('alive');
  hub.setProtoPhase('mounted');
  hub.setMountPhase('mounted', 1);
  expect(attach).toHaveBeenCalledTimes(1);

  return { hub, surface, leaseDispose };
}

describe('scroll terminal disposal through RuntimeModuleOrchestrator', () => {
  it('completes hub.dispose() cleanly after repeatable setProtoPhase("unmounted") when State retires before Scroll', () => {
    const { hub, surface, leaseDispose } = mountScrollOrchestrator();

    hub.setProtoPhase('unmounted');
    expect(leaseDispose).toHaveBeenCalledTimes(1);
    expect(surface.projection.get()).toBe('unresolved');

    expect(() => hub.dispose()).not.toThrow();
    expect(leaseDispose).toHaveBeenCalledTimes(1);
  });

  it('completes direct hub.dispose() cleanly while mounted and still releases the host lease', () => {
    const { hub, leaseDispose } = mountScrollOrchestrator();

    expect(() => hub.dispose()).not.toThrow();
    expect(leaseDispose).toHaveBeenCalledTimes(1);
  });
});
