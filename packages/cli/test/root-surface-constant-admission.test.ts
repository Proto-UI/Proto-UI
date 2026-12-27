import { expect, it } from 'vitest';
import ts from 'typescript';
import { constantModuleHasUnmodeledEffects } from '../src/services/constant-module-effects';

const hasEffects = (contract: string) =>
  constantModuleHasUnmodeledEffects(
    ts.createSourceFile(
      'surface-constants.ts',
      `
    import { definePrototype } from '@proto.ui/core/authoring';
    export const rows = ['small', 'large'];
    export const prototype = definePrototype({
      name: 'surface-constants', rootSurface: ${contract}, setup() { return r => r.slot(); }
    });`,
      ts.ScriptTarget.Latest,
      true
    )
  );

it.each([
  "{resolution: {kind:'host'}, layout: {kind:'neutral'}}",
  "{resolution: {kind:'declared', tag:'button'}, layout: {kind:'explicit', targets:{react:'inline-block', 'web-components':'inline-block', gpui:'box', flutter:'box'}}}",
  "{resolution: {kind:'declared', tag:'tr'}, contentModel:'table-row', layout:{kind:'explicit',targets:{react:'table-row'}}}",
])(
  'models validated fresh Root Surface data without excluding adjacent constants: %s',
  (contract) => {
    expect(hasEffects(contract)).toBe(false);
  }
);

it.each([
  "{get resolution() { rows.pop(); return {kind:'host'}; }, layout:{kind:'neutral'}}",
  "{resolution: consume(rows), layout:{kind:'neutral'}}",
  "{resolution: {kind:'host'}, layout:{kind:'neutral'}, ...rows}",
  "{resolution: {kind:'host'}, layout:{kind:'neutral'}, [rows.pop()]:1}",
  "{resolution: {kind:'host'}, layout:{kind:'neutral'}, __proto__:rows}",
  "{resolution: {kind:'host'}, layout:{kind:'neutral'}, layout:{kind:'neutral'}}",
  "{resolution: {kind:'host'}, layout:{kind:'explicit',targets:{react:'box'}}}",
  "{resolution: {kind:'transparent'}, layout:{kind:'neutral'}}",
])('does not admit effectful or invalid metadata: %s', (contract) => {
  expect(hasEffects(contract)).toBe(true);
});
