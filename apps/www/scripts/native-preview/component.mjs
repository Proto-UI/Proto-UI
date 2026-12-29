import { resolve } from 'node:path';
import { analyzeProtoProgram, createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';

export function liquidGlassComponents() {
  const root = resolve(import.meta.dirname, '../../../..');
  const sources = resolve(root, 'packages/prototypes/liquid-glass/src');
  const button = resolve(sources, 'button/button.proto.ts');
  const toggle = resolve(sources, 'toggle/toggle.proto.ts');
  const program = createProtoProgram({
    rootNames: [button, toggle],
    project: resolve(root, 'tsconfig.json'),
  });
  const { diagnostics } = analyzeProtoProgram(program);
  if (diagnostics.length) throw new Error(JSON.stringify(diagnostics));
  function produce(fileName, publicName) {
    const result = produceComponentIR(program, { fileName, publicName });
    if (result.status !== 'produced' || result.diagnostics.length)
      throw new Error(JSON.stringify(result.diagnostics));
    return result.component;
  }
  return {
    button: produce(button, 'LiquidGlassButton'),
    toggle: produce(toggle, 'LiquidGlassToggle'),
  };
}
