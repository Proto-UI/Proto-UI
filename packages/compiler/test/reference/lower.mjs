/**
 * Test-only lowering from semantic HIR to executable closures. It deliberately imports no
 * compiler passes, target emitter or production scheduler: authored helpers remain calls,
 * and a private write set defines the transaction instead of trusting realized commits.
 * Lower logical children, text and local input bindings without simulating a native renderer.
 */
import { createReferenceFactory, compare, ReferenceFailure, sync } from './execute.mjs';

export class ReferenceUnsupported extends Error {}
const unsupported = (detail) => {
  throw new ReferenceUnsupported(`Reference lowering: ${detail}`);
};
const number = (bits) => {
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, BigInt(`0x${bits}`));
  return view.getFloat64(0);
};
const literal = (value) =>
  value.kind === 'unit'
    ? undefined
    : value.kind === 'number'
      ? number(value.bits)
      : value.kind === 'numbers'
        ? Object.freeze(value.values.map(number))
        : value.kind === 'tokens'
          ? Object.freeze([...value.values])
          : value.value;
const equal = (left, right) => compare(left, right, (a, b) => a === b);

export function lowerReference(ir) {
  const bodies = new Map(),
    models = new Map(),
    visiting = new Set();
  for (const body of [ir, ...ir.components]) {
    if (bodies.has(body.id)) unsupported(`duplicate component ${body.id}`);
    bodies.set(body.id, body);
  }
  const keys = new Map(ir.keys.map((key) => [key.binding.id, key.debugName]));
  function component(id) {
    if (models.has(id)) return models.get(id);
    const body = bodies.get(id);
    if (!body) unsupported(`unknown component ${id}`);
    if (visiting.has(id)) unsupported(`recursive component ${id}`);
    visiting.add(id);
    const model = lowerBody(body, ir.types, keys, component, body === ir);
    visiting.delete(id);
    models.set(id, model);
    return model;
  }
  const root = component(ir.id);
  if (models.size !== bodies.size) unsupported('unlinked component declarations');
  return createReferenceFactory(root);
}

function lowerBody(ir, types, keys, component, root) {
  if (ir.domains?.length) unsupported('domains are outside the logical reference slice');
  const dynamic = new Map(),
    ownerOf = new Map(),
    optional = new Map();
  for (const prop of ir.props) {
    const type = prop.type.startsWith('data:') && types[Number(prop.type.slice(5))];
    if (type?.kind !== 'presence') continue;
    if (!root) unsupported('optional host input outside the root');
    optional.set(prop.id, prop.controlMode);
  }
  for (const pair of ir.controlled ?? []) {
    const input = ir.props.find((p) => p.id === pair.prop);
    if (pair.local === undefined && optional.has(pair.prop) && input.controlMode !== 'dynamic') {
      optional.set(pair.prop, 'fixed-instance');
      continue;
    }
    const field = ir.fields.find((f) => f.binding.id === pair.local);
    const type = input?.type.startsWith('data:') && types[Number(input.type.slice(5))];
    if (
      !root ||
      input?.controlMode !== 'dynamic' ||
      type?.kind !== 'presence' ||
      !field ||
      field.binding.type !== type.value ||
      ownerOf.has(pair.local) ||
      dynamic.has(pair.prop)
    )
      unsupported('controlled input outside a root dynamic pair');
    dynamic.set(pair.prop, pair.local);
    ownerOf.set(pair.local, pair.prop);
  }
  if (ir.tasks.some((task) => task.lifetime !== undefined && task.lifetime !== 'view'))
    unsupported('unknown task lifetime');
  if (ir.tasks.some((task) => !['latest', 'parallel', 'serial'].includes(task.policy)))
    unsupported('unknown task policy');
  if (
    ir.props.some(
      (prop) =>
        prop.controlMode && !dynamic.has(prop.id) && optional.get(prop.id) !== 'fixed-instance'
    )
  )
    unsupported('controlled inputs');
  if (types.some((type) => type.kind === 'part' || type.kind === 'parts'))
    unsupported('host handle values');
  const consumes = new Map();
  for (const { binding, key, optional: opt } of ir.consumes) {
    if (!keys.has(key)) unsupported(`unknown Context key ${key}`);
    consumes.set(binding.id, { key, optional: Boolean(opt) });
  }
  const definitions = new Map(ir.behaviors.map((fn) => [fn.binding.id, fn]));
  const signalNames = new Map(ir.signals.map((signal) => [signal.id, signal.name]));
  const lowered = new Map(),
    lowering = new Set();
  const compiled = (id) => {
    if (lowered.has(id)) return lowered.get(id);
    if (lowering.has(id)) unsupported(`recursive behavior ${id}`);
    const fn = definitions.get(id);
    if (!fn) unsupported(`unknown behavior ${id}`);
    lowering.add(id);
    const body = block(fn.body, fn.phase);
    const invoke = function* (runtime, execution, args) {
      const locals = new Map(fn.params.map((param, index) => [param.id, args[index]]));
      return (yield* body({ runtime, execution, locals }))?.value;
    };
    lowered.set(id, invoke);
    lowering.delete(id);
    return invoke;
  };
  const pure = (id) => {
    if (definitions.get(id)?.phase !== 'pure') unsupported(`expected pure behavior ${id}`);
    return compiled(id);
  };
  const lowerExpression = (node, readOnly) => {
    const expression = (child) => lowerExpression(child, readOnly);
    const read = (id, frame) =>
      frame.execution.tx.writes.has(id)
        ? frame.execution.tx.writes.get(id)
        : frame.runtime.fields.get(id);
    switch (node.kind) {
      case 'lit': {
        const value = literal(node.value);
        return () => value;
      }
      case 'ref':
        return (frame) => frame.locals.get(node.id);
      case 'state':
      case 'capture':
        return (frame) => read(node.id, frame);
      case 'prop':
        return (frame) => frame.runtime.props.get(node.id);
      case 'context': {
        if (!consumes.has(node.id)) unsupported(`unknown Context read ${node.id}`);
        const { key, optional: opt } = consumes.get(node.id);
        return opt
          ? (frame) =>
              frame.runtime.context.has(key) && frame.runtime.context.get(key) !== undefined
                ? Object.freeze({ kind: 'some', value: frame.runtime.context.get(key) })
                : Object.freeze({ kind: 'none' })
          : (frame) => frame.runtime.context.get(key);
      }
      case 'derived': {
        const fn = pure(node.id);
        return (frame) => sync(fn(frame.runtime, frame.execution, []));
      }
      case 'call': {
        if (!['pure', 'init'].includes(definitions.get(node.fn)?.phase))
          unsupported(`effectful expression call ${node.fn}`);
        const fn = compiled(node.fn),
          args = node.args.map(expression);
        return (frame) =>
          sync(
            fn(
              frame.runtime,
              frame.execution,
              args.map((arg) => arg(frame))
            )
          );
      }
      case 'unary': {
        const value = expression(node.value);
        return node.op === 'not' ? (frame) => !value(frame) : (frame) => -value(frame);
      }
      case 'bin': {
        const left = expression(node.left),
          right = expression(node.right);
        const operations = {
          add: (a, b) => a + b,
          sub: (a, b) => a - b,
          mul: (a, b) => a * b,
          div: (a, b) => a / b,
          mod: (a, b) => a % b,
          concat: (a, b) => a + b,
          eq: equal,
          neq: (a, b) => !equal(a, b),
          lt: (a, b) => a < b,
          lte: (a, b) => a <= b,
          gt: (a, b) => a > b,
          gte: (a, b) => a >= b,
        };
        if (node.op === 'and') return (frame) => left(frame) && right(frame);
        if (node.op === 'or') return (frame) => left(frame) || right(frame);
        const operation = operations[node.op];
        if (!operation) unsupported(`binary operation ${node.op}`);
        return (frame) => operation(left(frame), right(frame));
      }
      case 'cond': {
        const condition = expression(node.test),
          yes = expression(node.then),
          no = expression(node.else);
        return (frame) => (condition(frame) ? yes(frame) : no(frame));
      }
      case 'field': {
        const value = expression(node.value);
        return (frame) => value(frame)[node.field];
      }
      case 'tag': {
        const value = expression(node.value);
        return (frame) => value(frame)[node.discriminant ?? 'kind'];
      }
      case 'hasValue': {
        const value = expression(node.value);
        return (frame) => value(frame).kind === 'present';
      }
      case 'record': {
        const fields = node.fields.map((field) => [field.name, expression(field.value)]);
        return (frame) =>
          Object.freeze(Object.fromEntries(fields.map(([name, value]) => [name, value(frame)])));
      }
      case 'tagged': {
        const payload = expression(node.payload),
          type = types[Number(node.type.slice(5))];
        if (type?.kind !== 'tagged' && type?.kind !== 'presence')
          unsupported(`tagged type ${node.type}`);
        if (type.kind === 'presence')
          return node.tag === 'omitted'
            ? () => Object.freeze({ kind: 'omitted' })
            : (frame) => Object.freeze({ kind: 'present', value: payload(frame) });
        return (frame) => Object.freeze({ [type.discriminant]: node.tag, ...payload(frame) });
      }
      case 'list': {
        const items = node.items.map(expression);
        return (frame) => Object.freeze(items.map((item) => item(frame)));
      }
      case 'capOp': {
        if (!readOnly && node.cap === 'clock' && node.op === 'now' && !node.args.length)
          return (frame) => frame.runtime.clock.now();
        unsupported(`capability operation ${node.cap}.${node.op}`);
        break;
      }
      default:
        unsupported(`expression ${node.kind}`);
    }
  };
  const statement = (node, phase) => {
    const readOnly = phase === 'pure' || phase === 'init';
    const expression = (value) => lowerExpression(value, readOnly);
    if (readOnly && ['set', 'emit', 'fail', 'await'].includes(node.kind))
      unsupported(`${node.kind} in ${phase} behavior`);
    switch (node.kind) {
      case 'let': {
        const value = expression(node.value);
        return function* (frame) {
          frame.locals.set(node.binding.id, value(frame));
        };
      }
      case 'set': {
        const value = expression(node.value);
        return function* (frame) {
          frame.execution.tx.writes.set(node.target, value(frame));
        };
      }
      case 'emit': {
        const value = expression(node.value);
        const name = signalNames.get(node.target);
        return function* (frame) {
          const payload = value(frame);
          const { listeners } = frame.runtime;
          frame.execution.tx.effects.push((errors) => {
            const listener = listeners[name];
            if (listener == null) return;
            if (typeof listener !== 'function') throw new TypeError(`Invalid listener for ${name}`);
            try {
              listener.call(listeners, payload);
            } catch (error) {
              errors.push(error);
            }
          });
        };
      }
      case 'return': {
        const value = node.value ? expression(node.value) : () => undefined;
        return function* (frame) {
          return { value: value(frame) };
        };
      }
      case 'fail':
        return function* () {
          throw new ReferenceFailure(node.reason, node.source);
        };
      case 'if': {
        const condition = expression(node.test),
          yes = block(node.then, phase),
          no = block(node.else, phase);
        return function* (frame) {
          return yield* (condition(frame) ? yes : no)({ ...frame, locals: new Map(frame.locals) });
        };
      }
      case 'match': {
        const value = expression(node.value),
          arms = new Map(
            node.cases.map((arm) => [
              arm.tag,
              { body: block(arm.body, phase), binding: arm.binding },
            ])
          );
        return function* (frame) {
          const result = value(frame),
            tag = result[node.mode === 'presence' ? 'kind' : (node.discriminant ?? 'kind')];
          const arm = arms.get(tag);
          if (!arm) unsupported(`unmatched tag ${tag}`);
          const locals = new Map(frame.locals);
          if (arm.binding)
            locals.set(arm.binding.id, node.mode === 'presence' ? result.value : result);
          return yield* arm.body({ ...frame, locals });
        };
      }
      case 'call': {
        const args = node.args.map(expression);
        if (!node.effect || node.effect === 'invoke') {
          const callee = definitions.get(node.fn)?.phase;
          if (callee === 'task' || (readOnly && callee === 'action'))
            unsupported(`cannot invoke ${node.fn} in ${phase} behavior`);
          const fn = compiled(node.fn);
          return function* (frame) {
            yield* fn(
              frame.runtime,
              frame.execution,
              args.map((arg) => arg(frame))
            );
          };
        }
        if (readOnly || (node.effect !== 'start' && node.effect !== 'cancel'))
          unsupported(`effect ${node.effect}`);
        return function* (frame) {
          const values = args.map((arg) => arg(frame));
          frame.execution.tx.effects.push(() =>
            node.effect === 'start'
              ? frame.runtime.start(node.fn, values)
              : frame.runtime.cancel(node.fn)
          );
        };
      }
      case 'await': {
        if (phase !== 'task') unsupported(`await in ${phase} behavior`);
        const args = node.args.map(expression);
        return function* (frame) {
          const value = yield { external: node.extern, args: args.map((arg) => arg(frame)) };
          if (node.binding) frame.locals.set(node.binding.id, value);
        };
      }
      default:
        unsupported(`statement ${node.kind}; expected semantic HIR, not realized commits`);
    }
  };
  const block = (nodes, phase) => {
    const steps = nodes.map((node) => statement(node, phase));
    return function* (frame) {
      for (const step of steps) {
        const result = yield* step(frame);
        if (result) return result;
      }
    };
  };
  for (const fn of ir.behaviors) compiled(fn.binding.id);

  const action = (id) => {
    const fn = definitions.get(id);
    if (fn?.phase !== 'action') unsupported(`expected action ${id}`);
    return { invoke: compiled(id), returnsValue: fn.binding.type !== 'unit' };
  };
  const provides = new Map();
  for (const { key, fn } of ir.provides) {
    if (!keys.has(key) || provides.has(key)) unsupported(`unknown or duplicate provider ${key}`);
    provides.set(key, pure(fn));
  }

  // Host wrappers contribute text order but never introduce a logical owner.
  const children = [],
    content = [];
  function visit(node, parts = content) {
    if (node.kind === 'empty') return;
    if (node.kind === 'fragment') {
      node.children.forEach((child) => visit(child, parts));
    } else if (node.kind === 'element') {
      if (node.activate || node.disabled || node.tag === 'native-control')
        unsupported('element-specific input behavior');
      node.children.forEach((child) => visit(child, parts));
    } else if (node.kind === 'text') {
      const value = pure(node.value);
      parts.push((read) => read(value));
    } else if (node.kind === 'view-choice') {
      const selector = pure(node.selector);
      const yes = [],
        no = [];
      node.whenTrue.forEach((child) => visit(child, yes));
      node.whenFalse.forEach((child) => visit(child, no));
      parts.push((read, child) =>
        (read(selector) ? yes : no).map((part) => part(read, child)).join('')
      );
    } else if (node.kind === 'child') {
      if (parts !== content) unsupported('conditional logical children');
      const model = component(node.component),
        key = pure(node.key),
        inputs = new Map();
      for (const input of node.props) {
        const prop = model.props.find((candidate) => candidate.name === input.name);
        if (!prop || inputs.has(prop.id))
          unsupported(`unknown or duplicate child prop ${input.name}`);
        inputs.set(prop.id, pure(input.fn));
      }
      for (const prop of model.props) {
        if (inputs.has(prop.id)) continue;
        if (prop.default === undefined) unsupported(`missing child prop ${prop.name}`);
        inputs.set(prop.id, () => prop.default);
      }
      children.push({ model, key, inputs });
      parts.push((read, child) => child(read(key)).text);
    } else unsupported(`view ${node.kind}`);
  }
  visit(ir.view);

  // Only immediate, zero-duration presence has a deterministic physical boundary here.
  let present;
  for (const cap of ir.capabilities) {
    if (cap.kind === 'style-rule' && !cap.callback) {
      // The logical oracle preserves owners and transactions, not physical paint.
      // Still require pure inputs just as for template-local style reads.
      for (const input of cap.inputs) pure(input.fn);
      continue;
    }
    if (
      cap.kind !== 'presence' ||
      present ||
      cap.callback ||
      !['transition', 'immediate'].includes(cap.mode)
    )
      unsupported(`host capability ${cap.kind}`);
    const inputs = new Map(cap.inputs.map(({ name, fn }) => [name, fn]));
    for (const key of inputs.keys())
      if (key !== 'present' && key !== 'duration') unsupported(`presence input ${key}`);
    if (cap.mode === 'transition' || inputs.has('duration')) {
      const duration = definitions.get(inputs.get('duration'));
      const step = duration?.body[0];
      if (
        duration?.phase !== 'pure' ||
        duration.body.length !== 1 ||
        step.kind !== 'return' ||
        step.value?.kind !== 'lit' ||
        step.value.value.kind !== 'number' ||
        literal(step.value.value) !== 0
      )
        unsupported('timed host presence');
    }
    present = pure(inputs.get('present'));
  }
  const connections = new Map();
  for (const { event, scope, payload, fn, response } of ir.connections ?? []) {
    if (scope) unsupported(`${scope} input ${event}`);
    const group = connections.get(event) ?? { responses: [], actions: [] };
    if (payload) {
      const record = types[Number(payload.slice(5))];
      if (
        record?.kind !== 'record' ||
        record.fields.some((f) => !['text', 'bool'].includes(f.type))
      )
        unsupported(`input payload ${payload}`);
      if (group.payload && group.payload !== payload)
        unsupported(`inconsistent payloads for ${event}`);
      group.payload = payload;
      const fields = record.fields.map(({ name, type }) => [
        name,
        type === 'bool' ? 'boolean' : 'string',
      ]);
      group.snapshot = (facts) => {
        const values = {};
        for (const [name, type] of fields) {
          if (typeof facts?.[name] !== type)
            throw new TypeError(`Expected ${event}.${name}: ${type}`);
          values[name] = facts[name];
        }
        return Object.freeze(values);
      };
    }
    if (response) {
      if (
        response.kind !== 'prevent-default' ||
        definitions.get(response.when)?.binding.type !== 'bool'
      )
        unsupported(`input response for ${event}`);
      group.responses.push(pure(response.when));
    }
    for (const id of response ? [fn, response.when] : [fn]) {
      const params = definitions.get(id)?.params;
      if (
        !params ||
        params.length > 1 ||
        (params.length && (!payload || params[0].type !== payload))
      )
        unsupported(`input arguments for ${id}`);
    }
    group.actions.push(action(fn));
    connections.set(event, group);
  }
  return {
    children,
    text: (read, child) => content.map((part) => part(read, child)).join(''),
    connections,
    created: ir.created.map(action),
    unmounted: (ir.unmounted ?? []).map(action),
    present,
    provides,
    required: ir.consumes
      .filter((c) => !c.optional)
      .map(({ key, binding }) => ({
        key,
        debugName: keys.get(key),
        origin: `${ir.name}.${binding.name}`,
      })),
    dynamic,
    optional,
    props: ir.props.map((prop) => {
      const dataOf = (type) =>
        type.startsWith('data:') ? types[Number(type.slice(5))] : undefined;
      const outer = dataOf(prop.type);
      const type = outer?.kind === 'presence' ? outer.value : prop.type;
      const dt = dataOf(type);
      return {
        id: prop.id,
        name: prop.name,
        default: prop.default ? literal(prop.default) : undefined,
        ...(prop.empty
          ? {
              empty: prop.empty,
              kind: prop.options ? 'enum' : (dt?.kind ?? type),
              optional: outer?.kind === 'presence',
              options: prop.options ? [...prop.options] : undefined,
              constraints: prop.constraints,
            }
          : {}),
      };
    }),
    fields: ir.fields.map((field) => ({
      id: field.binding.id,
      init: compiled(field.init),
      owner: ownerOf.get(field.binding.id),
    })),
    observers: (ir.observers ?? []).map((observer) => ({
      watched: observer.watched.map(pure),
      fn: action(observer.fn),
    })),
    projections: ir.projections.map((item) => ({ name: item.name, fn: pure(item.fn) })),
    actions: ir.actions.map((item) => ({ name: item.name, fn: action(item.fn) })),
    tasks: new Map(
      ir.tasks.map((task) => [
        task.fn,
        {
          invoke: compiled(task.fn),
          policy: task.policy,
          viewOwned: task.lifetime === 'view',
        },
      ])
    ),
  };
}
