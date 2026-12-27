// A reference reading of the authoring surface, for differential tests only.
// It runs a prototype's setup and first render as plain JavaScript and returns
// the rendered tree, so a test can compare it with what a compiled target prints.
// It covers what the first render reads: props, state, derive, hooks and the view.
// Everything else (actions, rules, exposure, events, tasks) is a no-op.

const read = { get: (handle) => handle.read() };
const inert = new Proxy(function inert() {}, { get: () => inert, apply: () => inert });
let current;

function definition(values) {
  const handle = (fn) => ({ read: fn });
  const own = {
    props: {
      define: (spec) =>
        Object.fromEntries(
          Object.entries(spec).map(([name, field]) => [
            name,
            handle(() => values[name] ?? field.default),
          ])
        ),
    },
    state: {
      define: (_name, { initialize }) => {
        const value = initialize(read);
        return handle(() => value);
      },
    },
    derive: (_name, compute) => handle(() => compute(read)),
  };
  return new Proxy(own, { get: (target, key) => (key in target ? target[key] : inert) });
}

const node = (tag, attrs = {}, children = []) => ({
  tag,
  attrs,
  children: [children].flat(Infinity).filter((child) => child !== null),
});
const svgTag = { root: 'svg' };
const renderer = {
  ...read,
  el: (tag, options = {}, children = []) =>
    node(tag, { tabindex: options.tabIndex, disabled: options.disabled || undefined }, children),
  svg: new Proxy(
    {},
    {
      get:
        (_, kind) =>
        (attrs = {}, children = []) =>
          node(svgTag[kind] ?? kind, attrs, children),
    }
  ),
  slot: () => node('slot'),
};

export const tw = (tokens) => ({ tokens });
export const equals = (left, right) => Object.is(left, right);
export const createContextKey = (debugName) => ({ debugName });
export const declareExtern = (decl) => decl;
export const definePrototype = (decl) => decl;
export const defineAsHook = (decl) => () => decl.setup(current);

/** Runs `proto`'s setup with `values` as props and returns its first rendered tree. */
export function renderReference(proto, values = {}) {
  const outer = current;
  current = definition(values);
  try {
    const contract = proto.rootSurface;
    if (!contract) throw new TypeError('The reference prototype requires a Root Surface.');
    const tag = contract.resolution.kind === 'declared' ? contract.resolution.tag : 'div';
    const layout = contract.layout.kind === 'neutral' ? 'contents' : contract.layout.targets.react;
    if (!layout) throw new TypeError('The reference prototype requires React layout.');
    return node(tag, { 'data-pui-root-layout': layout }, proto.setup(current)(renderer));
  } finally {
    current = outer;
  }
}
