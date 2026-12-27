import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';

const fixture = new URL('./authoring-feedback/feedback.proto.ts.txt', import.meta.url);
const rules = [
  "def.rule({ when: read => read.get(active), style: tw('p-4 on') });",
  "def.rule({ when: read => read.get(props.strong), style: tw('p-8') });",
];

/** A root whose base style, a local-state rule and an input rule all claim the padding group. */
export function styleRuleSource(order = rules, template = "'Rules'") {
  const file = fileURLToPath(fixture);
  const source = `import { definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } }, name: 'style-rules', setup(def) {
      const props = def.props.define({ strong: { type: 'boolean', default: false } });
      const active = def.state.define<boolean>('active', { initialize: () => false });
      def.event.on('press.commit', def.action('toggle', run => run.set(active, !run.get(active))));
      def.rule({ when: () => true, style: tw('p-2 base') });
      ${order.join('\n')}
      return renderer => ${template};
    } });`;
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(new URL('tsconfig.json', fixture)),
      sourceOverrides: { [file]: source },
    }),
    { fileName: file, publicName: 'StyleRules' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

export const reversedStyleRuleSource = () => styleRuleSource([...rules].reverse());
