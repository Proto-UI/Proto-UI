import { resolve } from 'node:path';
import { analyzeProtoProgram, createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';

export function liquidGlassToggle() {
  const root = resolve(import.meta.dirname, '../../../..');
  const fileName = resolve(root, 'packages/prototypes/liquid-glass/src/toggle/toggle.proto.ts');
  const program = createProtoProgram({
    rootNames: [fileName],
    project: resolve(root, 'tsconfig.json'),
  });
  const { diagnostics } = analyzeProtoProgram(program);
  if (diagnostics.length) throw new Error(JSON.stringify(diagnostics));
  const result = produceComponentIR(program, { fileName, publicName: 'LiquidGlassToggle' });
  if (result.status !== 'produced' || result.diagnostics.length)
    throw new Error(JSON.stringify(result.diagnostics));
  return result.component;
}
