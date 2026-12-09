import { describe, expect, it } from 'vitest';
import { createContextKey, tw, type StyleHandle } from '@proto.ui/core';
import type { ExecPhase } from '@proto.ui/module-base';
import {
  CONTEXT_INSTANCE_TOKEN_CAP,
  CONTEXT_PARENT_CAP,
  ContextModuleDef,
  type ContextFacade,
} from '@proto.ui/module-context';
import { EFFECTS_CAP, FeedbackModuleDef } from '@proto.ui/module-feedback';
import { PropsModuleDef } from '@proto.ui/module-props';
import { RuleModuleDef, type RuleFacade, type RulePort } from '@proto.ui/module-rule';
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

  it('evaluates w.ctx(key) rules with required def.context.subscribe(key) and survives provider disposal', () => {
    const KEY = createContextKey<{ active: boolean }>('required-ctx-rule');
    const providerValue = { active: true };
    const parentToken = { id: 'parent' };
    const childToken = { id: 'child' };
    const parents = new Map<unknown, unknown>([
      [parentToken, null],
      [childToken, parentToken],
    ]);

    let parentPhase: ExecPhase = 'setup';
    const parentHub = new RuntimeModuleOrchestrator(
      { prototypeName: 'rule-ctx-parent', getPhase: () => parentPhase },
      [ContextModuleDef]
    );
    parentHub.getWiring().attach('context', [
      [CONTEXT_INSTANCE_TOKEN_CAP, parentToken],
      [CONTEXT_PARENT_CAP, (t: unknown) => parents.get(t) ?? null],
    ]);
    (parentHub.getFacades().context as ContextFacade).provide(KEY, providerValue);

    let childPhase: ExecPhase = 'setup';
    const childHub = new RuntimeModuleOrchestrator(
      { prototypeName: 'rule-ctx-child', getPhase: () => childPhase },
      [StateModuleDef, PropsModuleDef, ContextModuleDef, FeedbackModuleDef, RuleModuleDef]
    );
    const queued: StyleHandle[] = [];
    childHub.getWiring().attach('context', [
      [CONTEXT_INSTANCE_TOKEN_CAP, childToken],
      [CONTEXT_PARENT_CAP, (t: unknown) => parents.get(t) ?? null],
    ]);
    childHub
      .getWiring()
      .attach('feedback', [
        [EFFECTS_CAP, { queueStyle: (h: StyleHandle) => queued.push(h), requestFlush() {} }],
      ]);

    const ctxFacade = childHub.getFacades().context as ContextFacade;
    const ruleFacade = childHub.getFacades().rule as RuleFacade<any>;
    ctxFacade.subscribe(KEY);
    ruleFacade.rule({
      when: (w) => w.ctx(KEY).eq(providerValue as any),
      intent: (i) => i.feedback.style.use(tw('opacity-50')),
    });

    try {
      parentPhase = 'callback';
      childPhase = 'callback';
      parentHub.setInstancePhase('alive');
      parentHub.setProtoPhase('mounted');
      parentHub.setMountPhase('mounted', 1);

      childHub.setInstancePhase('alive');
      childHub.setMountPhase('mounted', 1);
      expect(() => childHub.setProtoPhase('mounted')).not.toThrow();
      expect(queued.at(-1)?.tokens).toEqual(['opacity-50']);

      // Disposing the parent provider disconnects the required subscription;
      // re-evaluating the rule must fail closed to non-match instead of throwing.
      parentHub.dispose();
      const rulePort = childHub.getPort<RulePort<any>>('rule')!;
      expect(() => rulePort.requestStyleReevaluation()).not.toThrow();
      expect(queued.at(-1)?.tokens).toEqual([]);
    } finally {
      childHub.dispose();
      parentHub.dispose();
    }
  });
});
