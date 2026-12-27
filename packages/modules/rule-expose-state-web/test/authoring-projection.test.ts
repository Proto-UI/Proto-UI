import { expect, it, vi } from 'vitest';
import { CapsVault } from '@proto.ui/module-base';
import { tw, type RuleSpec } from '@proto.ui/core';
import { attachAuthoringRuleProjection, readRootStyleEntries } from '@proto.ui/core/internal';
import { compileRule } from '../../rule/src/compile';
import { evaluateRulesToPlan } from '../../rule/src/eval';
import type { RuleExtension, RuleIR } from '../../rule/src/types';
import type { ExposeStateWebBinding } from '@proto.ui/module-expose-state-web';
import { createRuleExposeStateWebModule } from '../src/create';

it('projects presentation without filtering the callback bridge, replans binding changes and retains Root provenance', () => {
  const full = { __stateId: 'callback', get: () => false };
  const positive = { __stateId: 'pressed', get: () => false };
  const spec: RuleSpec<{}> = {
    when: (w) => w.state(full as never).eq(true),
    intent: (i) => i.feedback.style.use(tw('shadow-sm w-full')),
  };
  attachAuthoringRuleProjection(spec, [positive]);
  const rule: RuleIR<{}> = { id: 1, ...compileRule(spec) };
  expect(rule.deps).toEqual([
    { kind: 'state', id: 'callback' },
    { kind: 'state', id: 'pressed' },
  ]);
  const map = new Map<string, ExposeStateWebBinding>();
  let extension!: RuleExtension<{}>;
  const contribution = vi.fn();
  const reevaluate = vi.fn();
  const module = createRuleExposeStateWebModule({
    init: { prototypeName: 'authoring-projection', declarations: [] },
    caps: new CapsVault(),
    deps: {
      requirePort: (name: string) =>
        ({
          rule: {
            exportIR: () => [rule],
            registerExtension: (ext: RuleExtension<{}>) => {
              extension = ext;
            },
            requestStyleReevaluation: reevaluate,
          },
          'expose-state-web': { getExposedStateMap: () => map },
          feedback: { useStyleUnsafe: contribution },
        })[name],
    } as never,
  });
  const project = () => extension.transformRules!([rule], { props: {} });
  const plan = (callback: boolean, pressed: boolean) => {
    const ctx = {
      props: {},
      readState: (id: string) => (id === 'callback' ? callback : pressed),
    };
    return evaluateRulesToPlan(extension.transformRules!([rule], ctx), ctx);
  };
  module.hooks?.onMountPhase?.('mounted', 1);
  module.hooks?.afterRenderCommit?.();
  expect(project()).toEqual([rule]);
  map.set('pressed', { stateId: 'pressed', key: 'pressed', kind: 'bool', attr: 'data-pressed' });
  module.hooks?.afterRenderCommit?.();
  expect(reevaluate).toHaveBeenCalled();
  expect(project().map((r) => r.id)).toEqual([1]);
  expect(contribution).not.toHaveBeenCalled();
  expect(plan(false, false).tokens).toEqual(['data-[pressed]:shadow-sm', 'data-[pressed]:w-full']);
  expect(plan(false, true).tokens).toEqual([]);
  const active = plan(true, true);
  expect(active.tokens).toEqual(['shadow-sm', 'w-full']);
  expect(readRootStyleEntries(active.rootStyle!, 'rule').map((entry) => entry.authorToken)).toEqual(
    ['shadow-sm', 'w-full']
  );
  expect(rule.when).toEqual({ type: 'eq', left: { type: 'state', id: 'callback' }, right: true });
  map.set('other', { stateId: 'other', key: 'other', kind: 'bool', attr: 'data-pressed' });
  module.hooks?.afterRenderCommit?.();
  expect(project()).toEqual([rule]);
  expect(plan(false, false).tokens).toEqual([]);
  map.delete('other');
  module.hooks?.afterRenderCommit?.();
  expect(plan(false, false).tokens).toContain('data-[pressed]:shadow-sm');
  reevaluate.mockClear();
  map.clear();
  module.hooks?.afterRenderCommit?.();
  expect(reevaluate).toHaveBeenCalledOnce();
  expect(plan(false, false).tokens).toEqual([]);
  expect(plan(true, true).tokens).toEqual(['shadow-sm', 'w-full']);
  module.hooks?.dispose?.();
});
