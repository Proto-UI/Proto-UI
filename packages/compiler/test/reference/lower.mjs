/**
 * Test-only lowering from semantic HIR to executable closures. It deliberately imports no
 * compiler passes, target emitter or production scheduler: authored helpers remain calls,
 * and a private write set defines the transaction instead of trusting realized commits.
 * Scalar/value owners may share a UI execution domain. The oracle does not render a host tree.
 */
import { createReferenceFactory, compare, sync } from './execute.mjs';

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
  value.kind === 'number'
    ? number(value.bits)
    : value.kind === 'tokens'
      ? Object.freeze([...value.values])
      : value.value;
const equal = (left, right) => compare(left, right, (a, b) => a === b);

export function lowerReference(ir) {
  for (const key of [
    'components',
    'capabilities',
    'controlled',
    'domains',
    'provides',
    'created',
    'unmounted',
  ])
    if (ir[key]?.length) unsupported(`${key} is outside the single-instance reference slice`);
  if (ir.tasks.some((task) => task.lifetime === 'view')) unsupported('view-owned task lifetime');
  if (ir.props.some((prop) => prop.controlMode)) unsupported('controlled inputs');
  if (ir.types.some((type) => type.kind === 'part' || type.kind === 'parts'))
    unsupported('host handle values');
  if (
    ir.props.some(
      (prop) =>
        prop.type.startsWith('data:') && ir.types[Number(prop.type.slice(5))]?.kind === 'presence'
    )
  )
    unsupported('optional host input boundaries');
  if (ir.connections?.some((connection) => connection.response))
    unsupported('input-deadline responses');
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
    const body = block(fn.body);
    const invoke = function* (runtime, execution, args) {
      const locals = new Map(fn.params.map((param, index) => [param.id, args[index]]));
      return (yield* body({ runtime, execution, locals }))?.value;
    };
    lowered.set(id, invoke);
    lowering.delete(id);
    return invoke;
  };
  const expression = (node) => {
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
      case 'context':
        return (frame) => frame.runtime.context.get(node.id);
      case 'derived': {
        const fn = compiled(node.id);
        return (frame) => sync(fn(frame.runtime, frame.execution, []));
      }
      case 'call': {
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
          type = ir.types[Number(node.type.slice(5))];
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
        if (node.cap === 'clock' && node.op === 'now' && !node.args.length)
          return (frame) => frame.runtime.clock.now();
        unsupported(`capability operation ${node.cap}.${node.op}`);
        break;
      }
      default:
        unsupported(`expression ${node.kind}`);
    }
  };
  const statement = (node) => {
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
        return function* (frame) {
          const payload = value(frame);
          frame.execution.tx.effects.push(() =>
            frame.runtime.listeners[signalNames.get(node.target)]?.(payload)
          );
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
          throw { reason: node.reason, source: node.source };
        };
      case 'if': {
        const condition = expression(node.test),
          yes = block(node.then),
          no = block(node.else);
        return function* (frame) {
          return yield* (condition(frame) ? yes : no)({ ...frame, locals: new Map(frame.locals) });
        };
      }
      case 'match': {
        const value = expression(node.value),
          arms = new Map(
            node.cases.map((arm) => [arm.tag, { body: block(arm.body), binding: arm.binding }])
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
          const fn = compiled(node.fn);
          return function* (frame) {
            yield* fn(
              frame.runtime,
              frame.execution,
              args.map((arg) => arg(frame))
            );
          };
        }
        if (node.effect !== 'start' && node.effect !== 'cancel')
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
  const block = (nodes) => {
    const steps = nodes.map(statement);
    return function* (frame) {
      for (const step of steps) {
        const result = yield* step(frame);
        if (result) return result;
      }
    };
  };
  for (const fn of ir.behaviors) compiled(fn.binding.id);

  const action = (id) => ({
    invoke: compiled(id),
    returnsValue: definitions.get(id).binding.type !== 'unit',
  });
  return createReferenceFactory({
    props: ir.props.map((prop) => ({
      id: prop.id,
      default: prop.default ? literal(prop.default) : undefined,
    })),
    fields: ir.fields.map((field) => ({ id: field.binding.id, init: compiled(field.init) })),
    observers: (ir.observers ?? []).map((observer) => ({
      watched: observer.watched.map(compiled),
      fn: action(observer.fn),
    })),
    projections: ir.projections.map((item) => ({ name: item.name, fn: compiled(item.fn) })),
    actions: ir.actions.map((item) => ({ name: item.name, fn: action(item.fn) })),
    tasks: new Map(
      ir.tasks.map((task) => [task.fn, { invoke: compiled(task.fn), policy: task.policy }])
    ),
  });
}
