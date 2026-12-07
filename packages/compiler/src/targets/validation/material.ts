import type { Behavior, ComponentBody, DataType } from '../component-ir.ts';
import type { PresentationBinding } from '../presentation-ir.ts';
import { reject } from './diagnostic.ts';
import { matches } from './native-controls.ts';
import { list, location, resolve, shape } from './structure.ts';

const option = (value: string) => ({ tagged: { none: {}, some: { value } } });

const MATERIAL_SAMPLE = {
  record: {
    generation: 'number',
    revision: 'number',
    decision: 'text',
    requestedIntent: option('text'),
    selectedBackend: option('text'),
    selectedProfile: option('text'),
    effectiveMotion: option('text'),
    diagnostics: 'text-list',
  },
} as const;

export function checkMaterialSlot(
  body: ComponentBody,
  op: PresentationBinding,
  types: readonly DataType[],
  functions: ReadonlyMap<string, Behavior>
): void {
  const at = location(op, 'view binding', body.source);
  if (!Object.hasOwn(op, 'material')) {
    reject('ir-shape', at, 'Material view binding requires a material slot.', [body.id]);
  }
  if (op.inputs.length) {
    reject('ir-shape', at, 'Material view binding takes no dynamic presentation inputs.', [
      body.id,
    ]);
  }
  if (Object.hasOwn(op, 'mode') || Object.hasOwn(op, 'policies') || Object.hasOwn(op, 'regions')) {
    reject('ir-shape', at, 'Material view binding takes no mode, policies or regions.', [body.id]);
  }
  const slot = op.material!;
  shape(
    slot,
    'material slot',
    at,
    ['version', 'shape', 'source', 'fallback'],
    ['paintReservation']
  );
  if (slot.version !== 2) {
    reject('ir-shape', at, 'Material slot version must be 2.', [body.id]);
  }
  shape(slot.shape, 'material shape', at, ['kind', 'geometry']);
  if (slot.shape.kind !== 'rounded-rect' || slot.shape.geometry !== 'style') {
    reject('ir-shape', at, 'Invalid material shape declaration.', [body.id]);
  }
  shape(slot.fallback, 'material fallback', at, ['fill', 'foreground']);
  if (slot.fallback.fill !== 'style' || slot.fallback.foreground !== 'style') {
    reject('ir-shape', at, 'Invalid material fallback declaration.', [body.id]);
  }
  if (Object.hasOwn(slot, 'paintReservation') && slot.paintReservation !== 'required') {
    reject('ir-shape', at, 'Invalid material paintReservation.', [body.id]);
  }
  const src = slot.source;
  const kind = src?.kind;
  if (kind === 'in-app-backdrop' || kind === 'behind-window') {
    shape(src, 'material source', at, ['kind']);
  } else if (kind === 'owned-scene') {
    shape(src, 'material source', at, ['kind', 'slot']);
    if (typeof src.slot !== 'string' || !src.slot.trim()) {
      reject('ir-shape', at, 'Owned-scene material source requires a nonempty slot.', [body.id]);
    }
  } else {
    reject('ir-shape', at, 'Unknown material source kind.', [body.id]);
  }
  if (Object.hasOwn(op, 'callback')) {
    const fn = resolve(functions, op.callback!, 'material callback', at, body.id);
    if (
      fn.phase !== 'action' ||
      fn.binding.type !== 'unit' ||
      fn.params.length !== 1 ||
      !matches(types, fn.params[0]!.type, MATERIAL_SAMPLE)
    ) {
      reject('type-mismatch', at, 'Invalid material sample callback signature.', [body.id]);
    }
  }
}

export function checkMaterialRules(
  body: ComponentBody,
  functions: ReadonlyMap<string, Behavior>
): void {
  if (!Object.hasOwn(body, 'materialRules')) return;
  const rules = body.materialRules!;
  list(rules, 'material rules', body.source);
  if (!body.presentation?.some((op) => op.kind === 'material')) {
    reject('ir-shape', rules[0]?.source ?? body.source, 'Material rules require a material slot.', [
      body.id,
    ]);
  }
  for (const rule of rules) {
    const at = location(rule, 'material rule', body.source);
    shape(rule, 'material rule', at, ['source', 'when', 'candidate']);
    const when = resolve(functions, rule.when, 'material rule predicate', at, body.id);
    if (when.phase !== 'pure' || when.params.length || when.binding.type !== 'bool') {
      reject('type-mismatch', at, 'Material rule predicate must be zero-arg pure bool.', [
        body.id,
        rule.when,
      ]);
    }
    const candidate = rule.candidate;
    if (candidate?.intent === 'liquid-glass') {
      shape(candidate, 'material candidate', at, ['intent'], ['variant', 'tint', 'deformation']);
      if (
        Object.hasOwn(candidate, 'variant') &&
        candidate.variant !== 'regular' &&
        candidate.variant !== 'clear'
      ) {
        reject('ir-shape', at, 'Invalid liquid-glass variant.', [body.id]);
      }
      if (Object.hasOwn(candidate, 'tint') && candidate.tint !== 'style-fill') {
        reject('ir-shape', at, 'Invalid liquid-glass tint.', [body.id]);
      }
      if (Object.hasOwn(candidate, 'deformation')) {
        const def = candidate.deformation;
        shape(def, 'material deformation', at, ['kind', 'phase'], ['contact']);
        if (
          def!.kind !== 'press' ||
          (def!.phase !== 'rest' && def!.phase !== 'pressed') ||
          (Object.hasOwn(def!, 'contact') && def!.contact !== 'pointer')
        ) {
          reject('ir-shape', at, 'Invalid liquid-glass press deformation.', [body.id]);
        }
      }
    } else if (candidate?.intent === 'adaptive-blur') {
      shape(candidate, 'material candidate', at, ['intent'], ['tone']);
      if (
        Object.hasOwn(candidate, 'tone') &&
        candidate.tone !== 'system' &&
        candidate.tone !== 'light' &&
        candidate.tone !== 'dark'
      ) {
        reject('ir-shape', at, 'Invalid adaptive-blur tone.', [body.id]);
      }
    } else {
      reject('ir-shape', at, 'Unknown material candidate intent.', [body.id]);
    }
  }
}
