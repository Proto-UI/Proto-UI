// @vitest-environment node
import path from 'node:path';
import { expect, it } from 'vitest';
import { createProtoProgram } from '../../../compiler/src/frontend.ts';
import { produceComponentIR } from '../../../compiler/src/producer.ts';
import { compileComponent, PROTO_TARGETS } from '../../../compiler/src/browser.ts';

it('keeps standard Select Content portable and admits only its explicit retained Web export', async () => {
  const fileName = path.resolve(import.meta.dirname, '../src/select/content.proto.ts');
  const project = path.resolve(import.meta.dirname, '../../../../tsconfig.json');
  const program = createProtoProgram({ rootNames: [fileName], project });
  const standard = produceComponentIR(program, {
    fileName,
    publicName: 'ShadcnSelectContent',
  });
  const named = produceComponentIR(program, {
    fileName,
    publicName: 'ShadcnWebRetainedSelectContent',
    exportName: 'webRetainedSelectContent',
  });
  expect(standard.status, JSON.stringify(standard.diagnostics)).toBe('produced');
  expect(named.status, JSON.stringify(named.diagnostics)).toBe('produced');
  if (standard.status !== 'produced' || named.status !== 'produced')
    throw Error('Select IR missing');
  expect(standard.diagnostics).toEqual([]);
  expect(named.diagnostics).toEqual([]);
  expect(
    standard.component.capabilities.find((part) => part.kind === 'presence')?.policies?.content
  ).toBeUndefined();
  expect(
    named.component.capabilities.find((part) => part.kind === 'presence')?.policies?.content
  ).toBe('retain');

  const shared = new Map(
    [
      ...(standard.component.families ?? []),
      ...standard.component.keys.map((key) => key.binding),
    ].map(({ id }, index) => [id, 'super::shared_' + index])
  );
  for (const target of PROTO_TARGETS) {
    const native = target === 'flutter' || target === 'gpui';
    if (native) {
      const { code } = await compileComponent({
        component: standard.component,
        target,
        options: target === 'gpui' ? { shared } : {},
      });
      expect(code.length).toBeGreaterThan(0);
      await expect(compileComponent({ component: named.component, target })).rejects.toThrow(
        /presence policy content=retain/
      );
    } else {
      const { code, warnings } = await compileComponent({ component: named.component, target });
      expect(code.length).toBeGreaterThan(0);
      expect(warnings).toEqual([]);
    }
  }
}, 90000);
