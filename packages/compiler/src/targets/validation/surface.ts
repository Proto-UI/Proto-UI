import { checkPresentation } from './presentation.ts';
import { checkNativeControl } from './native-controls.ts';
import { svgTag, svgAttribute, requiredGeometry } from '../svg.ts';
import {
  lookupDataType,
  type Behavior,
  type Binding,
  type ChildView,
  type NamedBehavior,
  type SourceSpan,
  type Value,
  type ViewNode,
} from '../component-ir.ts';
import { componentViewBindings, viewNodes, type ViewBinding } from '../view.ts';
import { ComponentIRDiagnostic, reject, requireType } from './diagnostic.ts';
import type { References } from './graph.ts';
import {
  checkStoredType,
  declarePublicName,
  list,
  location,
  member,
  name,
  resolve,
  shape,
  text,
  variant,
} from './structure.ts';
import type { BodyDeclarations, UnitDeclarations } from './unit.ts';

const nodeFields = {
  slot: ['kind', 'source'],
  svg: ['kind', 'tag', 'attributes', 'children', 'source'],
  'geometry-choice': ['kind', 'selector', 'cases', 'source'],
  element: ['kind', 'tag', 'children', 'source'],
  text: ['kind', 'value', 'source'],
  child: ['kind', 'component', 'key', 'props', 'source'],
} satisfies Record<ViewNode['kind'], readonly string[]>;
const elementRoles = ['style', 'disabled', 'tabIndex', 'activate'] as const;
const elementTypes = {
  style: 'tokens',
  disabled: 'bool',
  tabIndex: 'number',
  activate: 'unit',
} as const;
const tags = {
  'native-control': true,
  span: true,
  i: true,
  section: true,
  div: true,
  button: true,
} as const;

function requirePhase(
  fn: Behavior,
  expected: Behavior['phase'],
  label: string,
  source: SourceSpan
): void {
  if (fn.phase !== expected) {
    reject(
      'invalid-phase',
      source,
      `${label} requires a ${expected} behavior, received ${fn.phase}. Reference a behavior of the declared phase.`,
      [fn.binding.id]
    );
  }
}

function requireNoArguments(fn: Behavior, label: string, source: SourceSpan): void {
  if (fn.params.length) {
    reject(
      'wrong-arity',
      source,
      `${label} supplies no arguments, but ${JSON.stringify(fn.binding.id)} declares ${fn.params.length}. Reference a zero-parameter behavior.`,
      [fn.binding.id]
    );
  }
}

/** Check the domains of inputs and literals returned by a selector after its CFG has been validated. */
export function checkGeometrySelectors(owner: BodyDeclarations): void {
  for (const node of viewNodes(owner.body.view)) {
    if (node.kind !== 'geometry-choice') continue;
    const keys = new Set(node.cases.map((arm) => arm.key));
    const selector = owner.functions.get(node.selector)!;
    for (const { end } of selector.blocks) {
      if (end.kind !== 'return') continue;
      let value = end.value;
      while (value?.kind === 'widen-text') value = value.value;
      let options: readonly string[] | undefined;
      if (value?.kind === 'prop') {
        const prop = owner.values.get(value.id)!.binding;
        options = owner.props.get(prop.name)?.options;
      } else if (value?.kind === 'text') options = [value.value];
      else if (value?.kind === 'literal-text') {
        const literal = lookupDataType(owner.types, value.type);
        if (literal?.kind === 'text-literal') options = [literal.value];
      } else continue;
      if (!options || options.some((key) => !keys.has(key))) {
        reject(
          'ir-shape',
          node.source,
          'The geometry alternatives must cover every possible selector key.',
          [owner.body.id, node.selector]
        );
      }
    }
  }
}

/** Check that every value supplied to a child's enum input is proven within its declared options. */
export function checkChildEnumProps(owner: BodyDeclarations, unit: UnitDeclarations): void {
  function behaviorOptions(
    fn: Behavior,
    argDomains: ReadonlyMap<string, ReadonlySet<string>>,
    seenFns: ReadonlySet<string>
  ): ReadonlySet<string> | undefined {
    const blocks = new Map(fn.blocks.map((block) => [block.id, block]));
    const localDefs = new Map<string, Value>();
    const incoming = new Map<string, Value[]>();
    const pushIncoming = (paramId: string, value: Value) => {
      let list = incoming.get(paramId);
      if (!list) {
        list = [];
        incoming.set(paramId, list);
      }
      list.push(value);
    };
    const recordEdge = (blockId: string, args: readonly Value[], offset = 0) => {
      const target = blocks.get(blockId);
      if (!target) return;
      for (let i = 0; i < args.length; i++) {
        const param = target.params[i + offset];
        if (param) pushIncoming(param.id, args[i]!);
      }
    };
    for (const block of fn.blocks) {
      for (const step of block.instructions) {
        if (step.kind === 'let') localDefs.set(step.binding.id, step.value);
      }
      const end = block.end;
      if (end.kind === 'jump') recordEdge(end.to.block, end.to.args);
      else if (end.kind === 'branch') {
        recordEdge(end.yes.block, end.yes.args);
        recordEdge(end.no.block, end.no.args);
      } else if (end.kind === 'presence') {
        const presentBlock = blocks.get(end.present.block);
        if (presentBlock?.params[0]) pushIncoming(presentBlock.params[0].id, end.value);
        recordEdge(end.present.block, end.present.args, 1);
        recordEdge(end.omitted.block, end.omitted.args);
      } else if (end.kind === 'match') {
        for (const arm of end.cases) {
          const target = blocks.get(arm.to.block);
          const offset = target && target.params.length === arm.to.args.length + 1 ? 1 : 0;
          recordEdge(arm.to.block, arm.to.args, offset);
        }
      }
    }

    const valueOptions = (
      raw: Value,
      seenLocals: ReadonlySet<string>
    ): ReadonlySet<string> | undefined => {
      let current = raw;
      while (current.kind === 'widen-text') current = current.value;
      if (current.kind === 'text') return new Set([current.value]);
      if (current.kind === 'literal-text') {
        const data = lookupDataType(owner.types, current.type);
        return data?.kind === 'text-literal' ? new Set([data.value]) : undefined;
      }
      if (current.kind === 'prop') {
        const prop = owner.values.get(current.id)!.binding;
        const options = owner.props.get(prop.name)?.options;
        return options ? new Set(options) : undefined;
      }
      if (current.kind === 'local') {
        const arg = argDomains.get(current.id);
        if (arg) return arg;
        if (seenLocals.has(current.id)) return new Set();
        const nextSeen = new Set(seenLocals).add(current.id);
        const def = localDefs.get(current.id);
        if (def) return valueOptions(def, nextSeen);
        const edges = incoming.get(current.id);
        if (!edges || edges.length === 0) return undefined;
        const result = new Set<string>();
        for (const edge of edges) {
          const opts = valueOptions(edge, nextSeen);
          if (!opts) return undefined;
          for (const option of opts) result.add(option);
        }
        return result;
      }
      if (current.kind === 'call') {
        const callee = owner.functions.get(current.fn);
        if (!callee || seenFns.has(current.fn)) return undefined;
        const nextArgs = new Map<string, ReadonlySet<string>>();
        for (let i = 0; i < callee.params.length; i++) {
          const arg = current.args[i];
          if (!arg) continue;
          const opts = valueOptions(arg, seenLocals);
          if (opts) nextArgs.set(callee.params[i]!.id, opts);
        }
        return behaviorOptions(callee, nextArgs, new Set(seenFns).add(current.fn));
      }
      return undefined;
    };

    const result = new Set<string>();
    for (const { end } of fn.blocks) {
      if (end.kind !== 'return') continue;
      if (!end.value) return undefined;
      const opts = valueOptions(end.value, new Set());
      if (!opts) return undefined;
      for (const option of opts) result.add(option);
    }
    return result;
  }

  for (const node of viewNodes(owner.body.view)) {
    if (node.kind !== 'child') continue;
    const target = unit.bodies.get(node.component)!;
    for (const prop of node.props) {
      const input = target.props.get(prop.name)!;
      if (!input.options) continue;
      const allowed = new Set(input.options);
      const fn = owner.functions.get(prop.fn)!;
      const actual = behaviorOptions(fn, new Map(), new Set([fn.binding.id]));
      if (!actual || [...actual].some((option) => !allowed.has(option))) {
        reject(
          'child-input',
          prop.source,
          `Child input ${JSON.stringify(prop.name)} requires one of ${input.options.map((option) => JSON.stringify(option)).join(', ')}.`,
          [owner.body.id, prop.fn, node.component, input.id]
        );
      }
    }
  }
}

export function checkSurface(
  owner: BodyDeclarations,
  unit: UnitDeclarations,
  children: References
): {
  view: ViewBinding[];
  missing: ComponentIRDiagnostic | undefined;
} {
  const { body, functions, types } = owner;
  let missing: ComponentIRDiagnostic | undefined;

  function zeroArgument(
    key: string,
    phase: Behavior['phase'],
    label: string,
    source: SourceSpan
  ): Behavior {
    const fn = resolve(functions, key, `${label} behavior`, source, body.id);
    requirePhase(fn, phase, label, source);
    requireNoArguments(fn, label, source);
    return fn;
  }
  function checkNamed(entries: readonly NamedBehavior[], kind: 'projection' | 'action'): void {
    const names = new Map<string, Binding>();
    for (const entry of entries) {
      const ref = member(entry, 'fn');
      const target = typeof ref === 'string' ? functions.get(ref) : undefined;
      const source = target?.binding.source ?? body.source;
      shape(entry, `public ${kind}`, source, ['name', 'fn']);
      const fn = resolve(functions, entry.fn, `Public ${kind} behavior`, source, body.id);
      name(entry.name, `public ${kind} name`, source, [fn.binding.id]);
      for (const binding of [fn.binding, ...fn.params])
        checkStoredType(binding.type, types, binding.source);
      declarePublicName(names, entry.name, fn.binding, `Public ${kind}`);
      requirePhase(
        fn,
        kind === 'projection' ? 'pure' : 'action',
        `Public ${kind} ${JSON.stringify(entry.name)}`,
        source
      );
      if (kind === 'projection') requireNoArguments(fn, 'A public readonly projection', source);
      else if (fn.binding.type !== 'unit' && !missing) {
        missing = new ComponentIRDiagnostic(
          'action-result',
          source,
          `Host dispatch of ${JSON.stringify(entry.name)} needs transport for its ${fn.binding.type} result across queued reentry.`,
          [entry.fn]
        );
      }
    }
  }
  for (const field of body.fields) {
    const { binding } = field;
    const fn = zeroArgument(
      field.init,
      'init',
      `Initializer for ${JSON.stringify(binding.id)}`,
      binding.source
    );
    requireType(fn.binding.type, binding.type, 'Field initializer result', binding.source, [
      binding.id,
      field.init,
    ]);
  }
  const provided = new Set<string>();
  for (const provider of body.provides) {
    const source = location(provider, 'Context provider', body.source);
    shape(provider, 'Context provider', source, ['key', 'fn', 'source']);
    const key = resolve(unit.keys, provider.key, 'Provided Context key', source, body.id);
    if (provided.has(provider.key)) {
      reject(
        'duplicate-binding',
        source,
        `Component ${JSON.stringify(body.id)} provides Context key ${JSON.stringify(provider.key)} twice.`,
        [body.id, provider.key]
      );
    }
    provided.add(provider.key);
    const fn = zeroArgument(provider.fn, 'pure', 'Context provider', source);
    requireType(fn.binding.type, key.binding.type, 'Context provider result', source, [
      provider.key,
      provider.fn,
    ]);
  }
  checkNamed(body.projections, 'projection');
  checkNamed(body.actions, 'action');

  let triggerChild: string | undefined;
  function checkChild(node: ChildView): void {
    const at = node.source;
    const target = resolve(unit.bodies, node.component, 'Child component', at, body.id);
    if (body.traits?.trigger && target.body.traits?.trigger) {
      if (triggerChild)
        reject(
          'trigger-branch',
          at,
          'Sibling triggers would create two surfaces for the same trigger group.',
          [body.id, triggerChild, node.component]
        );
      triggerChild = node.component;
    }
    children.set(node.component, at);
    const key = zeroArgument(node.key, 'pure', 'Child key', at);
    if (key.binding.type === 'number') {
      missing ??= new ComponentIRDiagnostic(
        'numeric-child-key',
        at,
        'Stable numeric child keys need numeric identity lowering on this target path.',
        [body.id, node.component, node.key]
      );
    } else {
      requireType(key.binding.type, 'text', 'Child key', at, [body.id, node.key]);
    }
    list(node.props, 'child props', at);
    const supplied = new Set<string>();
    for (const prop of node.props) {
      const source = location(prop, 'child prop', at);
      shape(prop, 'child prop', source, ['name', 'fn', 'source']);
      text(prop.name, 'child prop name', source, [body.id, node.component]);
      const input = target.props.get(prop.name);
      if (!input)
        reject(
          'child-input',
          source,
          `Child ${JSON.stringify(node.component)} has no input named ${JSON.stringify(prop.name)}.`,
          [body.id, node.component]
        );
      if (supplied.has(prop.name))
        reject(
          'duplicate-name',
          source,
          `Child input ${JSON.stringify(prop.name)} is supplied twice.`,
          [body.id, node.component, input.id]
        );
      supplied.add(prop.name);
      const fn = zeroArgument(prop.fn, 'pure', `Child input ${JSON.stringify(prop.name)}`, source);
      const data = lookupDataType(types, input.type);
      const expected = data?.kind === 'presence' ? data.value : input.type;
      if (fn.binding.type !== expected) {
        reject(
          'child-input',
          source,
          `Child input ${JSON.stringify(prop.name)} requires ${expected}, received ${fn.binding.type}.`,
          [body.id, prop.fn, node.component, input.id]
        );
      }
    }
    for (const input of target.props.values()) {
      if (
        !supplied.has(input.name) &&
        !Object.hasOwn(input, 'default') &&
        lookupDataType(types, input.type)?.kind !== 'presence'
      ) {
        reject(
          'child-input',
          at,
          `Child ${JSON.stringify(node.component)} requires its input ${JSON.stringify(input.name)}.`,
          [body.id, node.component, input.id]
        );
      }
    }
  }

  const active = new Set<ViewNode>();
  let slot = false;
  function checkNode(node: ViewNode, parent: SourceSpan, geometry = false): void {
    const source = location(node, 'view node', parent);
    variant(
      node,
      'view node',
      source,
      nodeFields,
      [body.id],
      member(node, 'kind') === 'element' ? elementRoles : []
    );
    if (active.has(node)) reject('ir-shape', source, 'A view node cannot contain itself.');
    if (geometry && node.kind !== 'svg' && node.kind !== 'geometry-choice')
      reject('ir-shape', source, 'SVG children must be vector geometry.', [body.id]);
    switch (node.kind) {
      case 'slot':
        if (slot)
          reject('duplicate-slot', source, 'A component has one default content slot.', [body.id]);
        slot = true;
        break;
      case 'svg': {
        if (!svgTag(node.tag) || (node.tag === 'svg') === geometry)
          reject('ir-shape', source, 'SVG geometry must be inside a single SVG viewport.', [
            body.id,
          ]);
        list(node.attributes, 'SVG attributes', source);
        const names = new Set<string>();
        for (const attr of node.attributes) {
          const at = location(attr, 'SVG attribute', source);
          shape(attr, 'SVG attribute', at, ['name', 'fn', 'source']);
          name(attr.name, 'SVG attribute name', at, [body.id]);
          const fn = zeroArgument(attr.fn, 'pure', 'SVG attribute', at);
          if (!svgAttribute(node.tag, attr.name, fn.binding.type) || names.has(attr.name))
            reject('ir-shape', at, `Invalid or duplicate ${node.tag} attribute ${attr.name}.`, [
              body.id,
            ]);
          names.add(attr.name);
        }
        if (requiredGeometry(node.tag).some((key) => !names.has(key)))
          reject('ir-shape', source, `Missing required ${node.tag} geometry.`, [body.id]);
        list(node.children, 'SVG children', source);
        if (node.children.length && node.tag !== 'g' && node.tag !== 'svg')
          reject('ir-shape', source, 'Only an SVG viewport or group contains children.', [body.id]);
        active.add(node);
        for (const child of node.children) checkNode(child, source, true);
        active.delete(node);
        break;
      }
      case 'geometry-choice': {
        if (!geometry) reject('ir-shape', source, 'A geometry choice belongs inside a viewport.');
        const fn = zeroArgument(node.selector, 'pure', 'Geometry selector', source);
        requireType(fn.binding.type, 'text', 'Geometry selector', source, [body.id, node.selector]);
        list(node.cases, 'Geometry alternatives', source);
        if (!node.cases.length)
          reject('ir-shape', source, 'A geometry choice needs at least one key.');
        const keys = new Set<string>();
        active.add(node);
        for (const arm of node.cases) {
          shape(arm, 'Geometry alternative', source, ['key', 'children']);
          text(arm.key, 'Geometry key', source);
          if (keys.has(arm.key)) reject('ir-shape', source, `Duplicate geometry key ${arm.key}.`);
          keys.add(arm.key);
          list(arm.children, 'Geometry alternative children', source);
          for (const child of arm.children) checkNode(child, source, true);
        }
        active.delete(node);
        break;
      }
      case 'text': {
        const fn = zeroArgument(node.value, 'pure', 'View text', source);
        requireType(fn.binding.type, 'text', 'View text', source, [node.value]);
        break;
      }
      case 'child':
        checkChild(node);
        break;
      case 'element': {
        list(node.children, 'view children', source);
        if (
          node.tag === 'native-control' &&
          (node !== body.view ||
            !body.nativeControl ||
            node.children.length ||
            elementRoles.some((role) => role in node))
        )
          reject('ir-shape', source, 'A native surface is the exclusive root of its declaration.', [
            body.id,
          ]);
        if (typeof node.tag !== 'string' || !Object.hasOwn(tags, node.tag))
          reject(
            'ir-shape',
            source,
            'The element needs a tag from the checked receiving vocabulary.'
          );
        if (
          node.tag !== 'button' &&
          (node.disabled !== undefined || node.activate !== undefined) &&
          !missing
        ) {
          missing = new ComponentIRDiagnostic(
            'interactive-text',
            source,
            `Native press or disabled lowering on a ${node.tag} element is unavailable.`
          );
        }
        for (const role of elementRoles) {
          const key = node[role];
          if (key === undefined) continue;
          const fn = zeroArgument(
            key,
            role === 'activate' ? 'action' : 'pure',
            `View ${role}`,
            source
          );
          requireType(fn.binding.type, elementTypes[role], `View ${role}`, source, [key]);
        }
        active.add(node);
        for (const child of node.children) checkNode(child, source);
        active.delete(node);
        break;
      }
    }
  }
  const rootKind = member(body.view, 'kind');
  if (rootKind !== 'element' && rootKind !== 'svg' && rootKind !== 'slot') {
    reject(
      'ir-shape',
      location(body.view, 'component root', body.source),
      'The component root must be an element or its default content slot.'
    );
  }
  checkNode(body.view, body.source);
  checkNativeControl(body, types, functions);
  checkPresentation(body, types, functions, unit.families);
  return { view: componentViewBindings(body), missing };
}
