import { describe, expect, it } from 'vitest';
import { tw } from '@proto.ui/core';
import type { ExecPhase } from '@proto.ui/module-base';
import { FeedbackModuleDef } from '@proto.ui/module-feedback';
import { PropsModuleDef } from '@proto.ui/module-props';
import { RuleModuleDef, type RuleFacade } from '@proto.ui/module-rule';
import { StateModuleDef, type StateFacade } from '@proto.ui/module-state';
import { RuntimeModuleOrchestrator } from '../src/orchestrator/module-orchestrator';

describe('RuleModuleImpl State-backed disposal through RuntimeModuleOrchestrator', () => {
  it('ignores state disconnect notifications and completes hub.dispose() cleanly when State retires before Rule', () => {
    let phase: ExecPhase = 'setup';
    const hub = new RuntimeModuleOrchestrator(
      { prototypeName: 'rule-dispose-orchestrator', getPhase: () => phase },
      [StateModuleDef, PropsModuleDef, FeedbackModuleDef, RuleModuleDef]
    );

    const stateFacade = hub.getFacades().state as StateFacade;
    const ruleFacade = hub.getFacades().rule as RuleFacade<any>;
    const active = stateFacade.bool('active', false);

    ruleFacade.rule({
      when: (w) => w.state(active).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50')),
    });

    phase = 'callback';
    hub.setInstancePhase('alive');
    hub.setProtoPhase('mounted');
    hub.setMountPhase('mounted', 1);
    hub.afterRenderCommit();

    active.set(true);
    expect(() => hub.dispose()).not.toThrow();
  });
});
