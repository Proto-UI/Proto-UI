import { describe, expect, it } from 'vitest';
import type { A11ySemanticObjectSnapshot } from '@proto.ui/core';
import type { ExecPhase } from '@proto.ui/module-base';
import { A11Y_PROJECT_CAP, A11yModuleDef, type A11yFacade } from '@proto.ui/module-a11y';
import { StateModuleDef, type StateFacade } from '@proto.ui/module-state';
import { RuntimeModuleOrchestrator } from '../src/orchestrator/module-orchestrator';

describe('a11y State-backed relation and level disposal through RuntimeModuleOrchestrator', () => {
  it('completes terminal hub.dispose() cleanly when State retires before A11y', () => {
    let phase: ExecPhase = 'setup';
    const hub = new RuntimeModuleOrchestrator(
      { prototypeName: 'pr2295-probe', getPhase: () => phase },
      [StateModuleDef, A11yModuleDef]
    );
    const stateFacade = hub.getFacades().state as StateFacade;
    const a11yFacade = hub.getFacades().a11y as A11yFacade;

    const target = stateFacade.string('target', 'panel-1');
    const level = stateFacade.numberDiscrete('level', 2);

    a11yFacade.role('heading');
    a11yFacade.level(level);
    a11yFacade.relation('controls', { target });

    const projected: A11ySemanticObjectSnapshot[] = [];
    hub.getWiring().attach('a11y', [
      [
        A11Y_PROJECT_CAP,
        (snapshot: A11ySemanticObjectSnapshot) => {
          projected.push(snapshot);
        },
      ],
    ]);

    phase = 'callback';
    hub.setInstancePhase('alive');
    hub.setProtoPhase('mounted');
    hub.setMountPhase('mounted', 1);
    hub.afterRenderCommit();

    expect(projected.at(-1)?.relations.controls).toBe('panel-1');
    expect(projected.at(-1)?.level).toBe(2);

    target.set('panel-2');
    level.set(3);
    expect(projected.at(-1)?.relations.controls).toBe('panel-2');
    expect(projected.at(-1)?.level).toBe(3);

    const countBeforeDispose = projected.length;
    expect(() => hub.dispose()).not.toThrow();
    expect(projected.length).toBe(countBeforeDispose);
  });
});
