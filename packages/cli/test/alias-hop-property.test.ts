import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanRuleStateReads } from '../src/services/lowered-hook-coverage';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';
import { withTempDir } from './utils/temp-dir';

const CHAIN_LENGTHS = [1, 2, 3, 4] as const;
const SCENARIOS = ['captured', 'latest'] as const;

type Scenario = (typeof SCENARIOS)[number];

const stateAttribute = (index: number): string => `state${index}-flag`;

/**
 * Every alias captures its own hop before that hop is redeclared. Distinct hop
 * names keep the chain linear, while the later redeclarations make
 * exposure-position resolution retarget the captured aliases to the latest
 * state. Exposing the final hop is the reassignment control.
 */
function aliasChainSource(length: (typeof CHAIN_LENGTHS)[number], scenario: Scenario): string {
  const expectedIndex = scenario === 'captured' ? 0 : length;
  const exposedName = scenario === 'captured' ? `alias_${length}` : `hop_${length}`;
  const lines = [
    "import { definePrototype, tw } from '@proto.ui/core';",
    '',
    'const widget = definePrototype({',
    "  name: 'widget',",
    '  setup(def) {',
  ];

  for (let index = 0; index <= length; index += 1) {
    lines.push(`    const state_${index} = def.state.bool('state${index}Flag', false);`);
  }

  for (let index = 1; index <= length; index += 1) {
    lines.push(
      `    var hop_${index} = ${index === 1 ? 'state_0' : `alias_${index - 1}`};`,
      `    const alias_${index} = hop_${index};`,
      `    var hop_${index} = state_${length};`
    );
  }
  lines.push(
    `    def.expose.state('visible', ${exposedName});`,
    '    def.rule({',
    `      when: (w) => w.state(state_${expectedIndex}).eq(true),`,
    "      intent: (i) => i.feedback.style.use(tw('bg-accent')),",
    '    });',
    '  },',
    '});',
    '',
    'export default widget;'
  );

  return lines.join('\n');
}

describe.each(CHAIN_LENGTHS)('alias hop property with %i aliases', (length) => {
  it.each(SCENARIOS)('resolves the %s state at the exposure', async (scenario) => {
    const source = aliasChainSource(length, scenario);
    const expectedIndex = scenario === 'captured' ? 0 : length;
    const otherIndex = scenario === 'captured' ? length : 0;
    const expectedState = `state_${expectedIndex}`;
    const expectedAttribute = stateAttribute(expectedIndex);
    const otherAttribute = stateAttribute(otherIndex);

    const scan = scanRuleStateReads(source);
    expect(scan.unresolved).toEqual([]);
    expect(scan.exposedLocals).toEqual([
      { state: expectedState, exposedAs: 'visible', attribute: expectedAttribute },
    ]);

    await withTempDir('alias-hop-property-', async (dir) => {
      const file = path.join(dir, 'widget.proto.ts');
      await writeFile(file, source);
      const tokens = await collectProtoStyleTokensFromFiles([file]);
      expect(tokens).toContain(`data-[${expectedAttribute}]:bg-accent`);
      expect(tokens).not.toContain(`data-[${otherAttribute}]:bg-accent`);
    });
  });
});
