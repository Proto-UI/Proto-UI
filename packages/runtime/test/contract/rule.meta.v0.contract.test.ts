import { describe, expect, it } from 'vitest';
import type { DefHandle, Prototype } from '@proto.ui/core';
import { tw } from '@proto.ui/core';
import type { RuntimeHost } from '../../src';
import { executeWithHost } from '../../src';
import { RULE_META_GET_CAP } from '@proto.ui/module-rule-meta';

describe('runtime contract: rule meta (v0)', () => {
  it('evaluates when.meta using host-provided meta getter', () => {
    const proto: Prototype = {
      rootSurface: {
        resolution: { kind: 'host' },
        layout: {
          kind: 'explicit',
          targets: {
            react: 'block',
            vue3: 'block',
            vue2: 'block',
            'web-components': 'block',
            gpui: 'box',
            flutter: 'box',
          },
        },
      },
      name: 'rule-meta-dark-contract',
      setup(def: DefHandle<any>) {
        def.rule({
          when: (w) => w.meta('colorScheme').eq('dark'),
          intent: (i) => i.feedback.style.use(tw('bg-zinc-950')),
        });
        return (r: any) => [['ok']];
      },
    } as any;

    let colorScheme: 'light' | 'dark' = 'light';
    const host: RuntimeHost<any> = {
      prototypeName: proto.name,
      getRawProps() {
        return {};
      },
      commit(_children, signal) {
        signal?.done();
      },
      schedule(task) {
        task();
      },
      onRuntimeReady(wiring) {
        wiring.attach('rule-meta', [
          [RULE_META_GET_CAP, (key: string) => (key === 'colorScheme' ? colorScheme : undefined)],
        ]);
      },
    };

    const { controller } = executeWithHost(proto as any, host as any);

    let tokens = controller.getRuleStyleTokens();
    expect(tokens).toEqual([]);

    colorScheme = 'dark';
    tokens = controller.getRuleStyleTokens();
    expect(tokens).toContain('bg-zinc-950');
  });
});
