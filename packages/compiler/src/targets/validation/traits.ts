import type { Behavior, ComponentBody, SourceSpan, ValueType } from '../component-ir.ts';
import { reject, requireType } from './diagnostic.ts';
import { checkMaterialRules } from './material.ts';
import { list, location, name, resolve, shape, variant } from './structure.ts';
import type { ReadableField } from './value.ts';

const PREFERENCE_KEYS = [
  'preference.reducedMotion',
  'preference.reducedTransparency',
  'preference.contrast',
  'preference.forcedColors',
] as const;

function isPrivateEntryReused(body: ComponentBody, publishId: string): boolean {
  return (
    body.actions.some((a) => a.fn === publishId) ||
    body.presentation?.some((op) => op.callback === publishId) === true ||
    body.nativeControl?.callback === publishId ||
    body.connections?.some((c) => c.fn === publishId) === true
  );
}

export function checkPreferencePublication(
  body: ComponentBody,
  functions: ReadonlyMap<string, Behavior>
): void {
  const prefs = body.traits?.preferences;
  if (!prefs) return;
  const facts = prefs.items.map((item) => item.binding);
  const publish = functions.get(prefs.publish)!;
  const [block] = publish.blocks;
  if (
    publish.blocks.length !== 1 ||
    block!.end.kind !== 'return' ||
    block!.instructions.length !== facts.length ||
    facts.some((fact, i) => {
      const op = block!.instructions[i]!;
      return (
        op.kind !== 'write' ||
        op.target !== fact ||
        op.value.kind !== 'local' ||
        op.value.id !== publish.params[i]!.id
      );
    })
  ) {
    reject(
      'illegal-effect',
      prefs.source,
      'Preference publication must store all demanded preference facts together.',
      [body.id, prefs.publish]
    );
  }
  for (const fn of functions.values()) {
    if (fn === publish) continue;
    for (const block of fn.blocks)
      for (const op of block.instructions) {
        if (
          (op.kind === 'write' && facts.includes(op.target)) ||
          (op.kind === 'invoke' && op.fn === prefs.publish)
        )
          reject(
            'illegal-effect',
            op.source,
            'Only host observation may publish preference facts.',
            [body.id, fn.binding.id, prefs.publish]
          );
      }
  }
  if (isPrivateEntryReused(body, prefs.publish))
    reject('illegal-effect', prefs.source, 'Preference observation is a private host entry.', [
      body.id,
      prefs.publish,
    ]);
}

/** 先由普通 CFG 接收器验证所有指令和终结符，再检查限制写入来源的协议。 */
export function checkFocusPublication(
  body: ComponentBody,
  functions: ReadonlyMap<string, Behavior>
): void {
  const focus = body.traits?.focus;
  if (!focus) return;
  const facts = [focus.focused, focus.focusVisible];
  const publish = functions.get(focus.publish)!;
  const [block] = publish.blocks;
  if (
    publish.blocks.length !== 1 ||
    block!.end.kind !== 'return' ||
    block!.instructions.length !== 2 ||
    facts.some((fact, i) => {
      const op = block!.instructions[i]!;
      return (
        op.kind !== 'write' ||
        op.target !== fact ||
        op.value.kind !== 'local' ||
        op.value.id !== publish.params[i]!.id
      );
    })
  )
    reject(
      'illegal-effect',
      focus.source,
      'Focus publication must store both observed facts together.',
      [body.id, focus.publish]
    );
  for (const fn of functions.values()) {
    if (fn === publish) continue;
    for (const block of fn.blocks)
      for (const op of block.instructions) {
        if (
          (op.kind === 'write' && facts.includes(op.target)) ||
          (op.kind === 'invoke' && op.fn === focus.publish)
        )
          reject('illegal-effect', op.source, 'Only host observation may publish focus facts.', [
            body.id,
            fn.binding.id,
            focus.publish,
          ]);
      }
  }
  if (isPrivateEntryReused(body, focus.publish))
    reject('illegal-effect', focus.source, 'Focus observation is a private host entry.', [
      body.id,
      focus.publish,
    ]);
}

export function checkTraits(
  body: ComponentBody,
  functions: ReadonlyMap<string, Behavior>,
  values: ReadonlyMap<string, ReadableField>
): void {
  function endpoint(
    id: string,
    phase: Behavior['phase'],
    type: ValueType,
    at: SourceSpan,
    args: ValueType[] = []
  ) {
    const fn = resolve(functions, id, 'Trait or rule behavior', at, body.id);
    if (fn.phase !== phase)
      reject('invalid-phase', at, `Expected a ${phase} behavior.`, [body.id, id]);
    if (fn.params.length !== args.length)
      reject('wrong-arity', at, 'Incorrect trait callback arity.', [body.id, id]);
    fn.params.forEach((p, i) => requireType(p.type, args[i]!, 'Trait argument', at, [body.id, id]));
    requireType(fn.binding.type, type, 'Trait result', at, [body.id, id]);
  }
  const traits = body.traits;
  if (Object.hasOwn(body, 'traits')) {
    shape(
      traits,
      'portable traits',
      body.source,
      [],
      ['focus', 'accessible', 'trigger', 'controlLabel', 'preferences']
    );
    if (!Object.keys(traits!).length)
      reject('ir-shape', body.source, 'Omit an empty trait declaration.', [body.id]);
  }
  if (traits && Object.hasOwn(traits, 'focus')) {
    const focus = traits.focus!;
    const at = location(focus, 'focus owner', body.source);
    shape(
      focus,
      'focus owner',
      at,
      ['source', 'focused', 'focusVisible', 'publish'],
      ['disabled', 'command']
    );
    const facts = [focus.focused, focus.focusVisible];
    if (new Set(facts).size !== facts.length)
      reject('duplicate-binding', at, 'Focus facts need distinct locations.', [body.id]);
    for (const id of facts) {
      const field = resolve(values, id, 'Focus fact', at, body.id);
      if (field.kind !== 'state')
        reject('ir-shape', at, 'A focus fact requires owned state.', [id]);
      requireType(field.binding.type, 'bool', 'Focus fact', at, [id]);
      if (body.controlled?.some((p) => p.local === id))
        reject('illegal-effect', at, 'A focus fact has a single host owner.', [id]);
    }
    endpoint(focus.publish, 'action', 'unit', at, ['bool', 'bool']);
    if (Object.hasOwn(focus, 'disabled')) endpoint(focus.disabled!, 'pure', 'bool', at);
    if (Object.hasOwn(focus, 'command')) {
      name(focus.command, 'focus command', at);
      if ([...body.actions, ...body.projections].some((p) => p.name === focus.command))
        reject('duplicate-name', at, 'Focus command collides with a public member.', [body.id]);
    }
  }
  if (traits && Object.hasOwn(traits, 'accessible')) {
    const a = traits.accessible!;
    const at = location(a, 'accessible subject', body.source);
    shape(
      a,
      'accessible subject',
      at,
      ['source'],
      ['role', 'name', 'pressed', 'disabled', 'activate']
    );
    if (Object.hasOwn(a, 'role')) name(a.role, 'accessible role', at);
    for (const key of ['name', 'pressed', 'disabled'] as const)
      if (Object.hasOwn(a, key)) endpoint(a[key]!, 'pure', key === 'name' ? 'text' : 'bool', at);
    if (Object.hasOwn(a, 'activate')) endpoint(a.activate!, 'action', 'unit', at);
  }
  if (traits && Object.hasOwn(traits, 'trigger'))
    shape(traits.trigger, 'trigger member', location(traits.trigger, 'trigger', body.source), [
      'source',
    ]);
  if (traits && Object.hasOwn(traits, 'controlLabel')) {
    const label = traits.controlLabel!;
    const at = location(label, 'control label', body.source);
    variant(
      label,
      'control label',
      at,
      { label: ['source', 'kind', 'naming', 'activation'], target: ['source', 'kind', 'activate'] },
      [body.id]
    );
    if (label.kind === 'target') endpoint(label.activate, 'action', 'unit', at);
    else if (typeof label.naming !== 'boolean' || typeof label.activation !== 'boolean')
      reject('ir-shape', at, 'Label effects must be booleans.', [body.id]);
  }
  if (traits && Object.hasOwn(traits, 'preferences')) {
    const prefs = traits.preferences!;
    const at = location(prefs, 'preference trait', body.source);
    shape(prefs, 'preference trait', at, ['source', 'items', 'publish']);
    list(prefs.items, 'preference items', at);
    if (!prefs.items.length)
      reject('ir-shape', at, 'Preference trait requires at least one item.', [body.id]);
    const keys = new Set<string>();
    const bindings = new Set<string>();
    for (const item of prefs.items) {
      const site = location(item, 'preference item', at);
      shape(item, 'preference item', site, ['key', 'binding', 'source']);
      if (
        typeof item.key !== 'string' ||
        !(PREFERENCE_KEYS as readonly string[]).includes(item.key)
      )
        reject('ir-shape', site, 'Unknown preference key.', [body.id]);
      if (keys.has(item.key))
        reject('duplicate-binding', site, 'Duplicate preference key.', [body.id, item.key]);
      keys.add(item.key);
      if (bindings.has(item.binding))
        reject('duplicate-binding', site, 'Preference facts need distinct locations.', [body.id]);
      bindings.add(item.binding);
      const field = resolve(values, item.binding, 'Preference fact', site, body.id);
      if (field.kind !== 'state')
        reject('ir-shape', site, 'A preference fact requires owned state.', [item.binding]);
      requireType(field.binding.type, 'text', 'Preference fact', site, [item.binding]);
      if (body.controlled?.some((p) => p.local === item.binding))
        reject('illegal-effect', site, 'A preference fact has a single host owner.', [
          item.binding,
        ]);
    }
    endpoint(
      prefs.publish,
      'action',
      'unit',
      at,
      prefs.items.map(() => 'text')
    );
  }
  for (const rule of body.rules ?? []) {
    const at = location(rule, 'style rule', body.source);
    shape(rule, 'style rule', at, ['source', 'when', 'style']);
    endpoint(rule.when, 'pure', 'bool', at);
    endpoint(rule.style, 'pure', 'tokens', at);
  }
  checkMaterialRules(body, functions);
}
