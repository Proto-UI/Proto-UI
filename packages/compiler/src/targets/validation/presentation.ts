import type { Behavior, ComponentBody, DataType } from '../component-ir.ts';
import { presentationOps } from '../presentation-ir.ts';
import { matches } from './native-controls.ts';
import { reject } from './diagnostic.ts';
import { shape, list, location, resolve } from './structure.ts';

export function checkPresentation(
  body: ComponentBody,
  types: readonly DataType[],
  functions: ReadonlyMap<string, Behavior>
) {
  if (!Object.hasOwn(body, 'presentation')) return;
  const ops = body.presentation!;
  list(ops, 'presentation', body.source);
  const seen = new Set<string>();
  for (const op of ops) {
    const at = location(op, 'view binding', body.source);
    shape(op, 'view binding', at, ['kind', 'source', 'inputs'], ['callback', 'mode']);
    if (
      typeof op.kind !== 'string' ||
      !Object.hasOwn(presentationOps, op.kind) ||
      seen.has(op.kind)
    )
      reject('ir-shape', at, 'Unknown or duplicate view operation.');
    seen.add(op.kind);
    const schema = presentationOps[op.kind];
    if (
      schema.modes.length
        ? !(schema.modes as readonly string[]).includes(op.mode!)
        : Object.hasOwn(op, 'mode')
    )
      reject('ir-shape', at, 'Invalid presentation mode.');
    list(op.inputs, 'view inputs', at);
    const names = new Set<string>();
    for (const input of op.inputs) {
      const site = location(input, 'view input', at);
      shape(input, 'view input', site, ['name', 'fn', 'source']);
      const fn = resolve(functions, input.fn, 'view input', site, body.id);
      if (
        names.has(input.name) ||
        !Object.hasOwn(schema.inputs, input.name) ||
        fn.phase !== 'pure' ||
        fn.params.length ||
        !matches(types, fn.binding.type, (schema.inputs as Record<string, string>)[input.name]!)
      )
        reject('type-mismatch', site, 'Invalid view input domain or binding.');
      names.add(input.name);
    }
    if (schema.required.some((name) => !names.has(name)))
      reject('ir-shape', at, 'Missing required view input.');
    if (op.kind === 'axis' && !Object.hasOwn(op, 'callback'))
      reject('ir-shape', at, 'An axis requires a sample callback.');
    if (Object.hasOwn(op, 'callback')) {
      const fn = resolve(functions, op.callback!, 'view action', at, body.id);
      if (
        fn.phase !== 'action' ||
        fn.binding.type !== 'unit' ||
        fn.params.length !== 1 ||
        !matches(types, fn.params[0]!.type, {
          record: { generation: 'number', revision: 'number', ...schema.facts },
        })
      )
        reject('type-mismatch', at, 'Invalid view sample callback signature.');
    }
  }
  if (body.view.kind !== 'element' || body.view.tag === 'native-control' || body.nativeControl)
    reject('ir-shape', ops[0]?.source ?? body.source, 'A view binding requires a plain HTML root.');
  if (seen.has('window') && (body.view.children.length || !seen.has('scroll')))
    reject(
      'ir-shape',
      ops.find((op) => op.kind === 'window')!.source,
      'A keyed window materializes the children of its scroll surface.'
    );
}
