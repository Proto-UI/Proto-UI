import type { Behavior, ComponentBody, DataType } from '../component-ir.ts';
import type { UnitDeclarations } from './unit.ts';
import { presentationOps, presentationPolicies, isLayerBinding } from '../presentation-ir.ts';
import { matches } from './native-controls.ts';
import { reject } from './diagnostic.ts';
import { checkMaterialSlot } from './material.ts';
import { shape, list, location, resolve } from './structure.ts';

export function checkPresentation(
  body: ComponentBody,
  types: readonly DataType[],
  functions: ReadonlyMap<string, Behavior>,
  families: UnitDeclarations['families']
) {
  if (!Object.hasOwn(body, 'presentation')) return;
  const ops = body.presentation!;
  list(ops, 'presentation', body.source);
  const seen = new Set<string>();
  for (const op of ops) {
    const at = location(op, 'view binding', body.source);
    shape(
      op,
      'view binding',
      at,
      ['kind', 'source', 'inputs'],
      ['callback', 'mode', 'policies', 'regions', 'material']
    );
    if (
      typeof op.kind !== 'string' ||
      !Object.hasOwn(presentationOps, op.kind) ||
      seen.has(op.kind)
    )
      reject('ir-shape', at, 'Unknown or duplicate view operation.');
    seen.add(op.kind);
    if (op.kind !== 'material' && Object.hasOwn(op, 'material'))
      reject('ir-shape', at, 'Only a material declaration carries a material slot.');
    if (op.kind === 'material') {
      checkMaterialSlot(body, op, types, functions);
      continue;
    }
    const schema = presentationOps[op.kind];
    if (Object.hasOwn(op, 'policies')) {
      const allowed = presentationPolicies[op.kind];
      if (!allowed) reject('ir-shape', at, 'This declaration has no policy options.');
      shape(op.policies, 'view policies', at, [], Object.keys(allowed));
      for (const [name, value] of Object.entries(op.policies!)) {
        if (!allowed[name]!.includes(value)) reject('ir-shape', at, 'Invalid view policy.');
      }
    }
    if (Object.hasOwn(op, 'regions')) {
      const regions = op.regions!;
      shape(regions, 'overlay regions', at, ['family'], ['trigger', 'anchor']);
      const roles = families.get(regions.family);
      if (
        op.kind !== 'overlay' ||
        !roles ||
        !body.anatomy?.claims.some((c) => c.family === regions.family) ||
        (!regions.trigger && !regions.anchor) ||
        ['trigger', 'anchor'].some(
          (k) => Object.hasOwn(regions, k) && !roles.has(regions[k as 'trigger' | 'anchor']!)
        )
      )
        reject(
          'ir-shape',
          at,
          'Regions require roles in an anatomy family claimed by the overlay.'
        );
    }
    if (isLayerBinding(op.kind) && op.kind !== 'overlay' && !ops.some((o) => o.kind === 'overlay'))
      reject('ir-shape', at, 'A layer policy requires an overlay owner.');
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
    if (op.kind === 'positioning' && names.has('x') !== names.has('y'))
      reject('ir-shape', at, 'A point requires both coordinates.');
    if (['overlay', 'focusScope'].includes(op.kind) && Object.hasOwn(op, 'callback'))
      reject('ir-shape', at, 'This declaration has no callback.');
    if (['axis', 'boundary'].includes(op.kind) && !Object.hasOwn(op, 'callback'))
      reject('ir-shape', at, 'Missing required view callback.');
    if (Object.hasOwn(op, 'callback')) {
      const fn = resolve(functions, op.callback!, 'view action', at, body.id);
      if (
        fn.phase !== 'action' ||
        fn.binding.type !== 'unit' ||
        fn.params.length !== 1 ||
        !matches(
          types,
          fn.params[0]!.type,
          op.kind === 'boundary'
            ? 'text'
            : {
                record: { generation: 'number', revision: 'number', ...schema.facts },
              }
        )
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
