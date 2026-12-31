/** Turns a demo into the tree that a target prints, or into the first thing that the target lacks. */
import {
  lowerNativeStyles,
  nativeStyleDiagnostics,
  stylesFor,
  hasOwnText,
} from '@proto.ui/compiler/native-style';
import { createRules, nativeThemes, pageTokens, siteToken, themeFonts } from './styles.mjs';
import { createBridge } from './bridge.ts';
import { nodes } from './catalog.mjs';
import { moduleName, reasonOf, typeName } from './compile.mjs';

/** What a target lacks for one demo. The message is the reason that the previewer shows. */
export class Unavailable extends Error {}
const refuse = (reason) => {
  throw new Unavailable(reason);
};

const classesOf = (className = '') => className.split(/\s+/).filter(Boolean);

function hasSlot(view) {
  if (!view || typeof view !== 'object') return false;
  if (view.kind === 'slot') return true;
  return Object.values(view).some((value) =>
    Array.isArray(value) ? value.some(hasSlot) : hasSlot(value)
  );
}

/** A value type as `{ kind, of }`, or undefined for one that demo data cannot fill yet. */
function shape(component, type) {
  if (['bool', 'number', 'text'].includes(type)) return { kind: type };
  if (type === 'unit') return { kind: 'unit' };
  const declared = /^data:(\d+)$/.exec(type);
  const data = declared && component.types[Number(declared[1])];
  if (data?.kind === 'text-list') return { kind: 'texts' };
  if (data?.kind === 'presence') {
    const of = shape(component, data.value);
    return of && { kind: 'presence', of };
  }
  if (data?.kind === 'record') {
    const fields = data.fields.map(({ name, type }) => ({ name, of: shape(component, type) }));
    return fields.every(({ of }) => of) ? { kind: 'record', fields } : undefined;
  }
  return undefined;
}

function fits(value, { kind, of }) {
  if (kind === 'presence') return fits(value, of);
  if (kind === 'texts')
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
  return typeof value === { bool: 'boolean', text: 'string', number: 'number' }[kind];
}

function planProps(node, component, dynamic) {
  const given = node.props ?? {};
  const known = new Set(component.props.map(({ name }) => name));
  for (const name of Object.keys(given))
    if (!known.has(name)) refuse(`${node.prototypeId} has no ${name} property on this target.`);
  return component.props.flatMap((prop) => {
    const type = shape(component, prop.type);
    const value = given[prop.name];
    if (value === undefined && (!dynamic || !type)) return [];
    if (!type || (value !== undefined && !fits(value, type)))
      refuse(`${node.prototypeId} takes ${prop.name} as a value that a demo cannot give yet.`);
    const fallback = value ?? prop.default?.value ?? prop.default?.values;
    return [
      { name: prop.name, type, value: fallback, optional: prop.empty === 'fallback', dynamic },
    ];
  });
}

/** The box around each demo. It is the surface of `runtime-preview-surface.ts` without its fill. */
const STAGE = 'flex w-full items-center justify-center px-4 py-6 text-base text-foreground';

/** The attributes of a box that a native box has, or that say nothing outside a document. */
const ATTRIBUTES = {
  role: ['status', 'presentation', 'none'],
  'aria-live': ['polite'],
  'aria-atomic': ['true'],
  'aria-hidden': ['true'],
  dir: ['ltr'],
};

/** The display values that a token can give. */
const displayOf = (rule) =>
  rule?.declarations.filter(([property]) => property === 'display').map(([, value]) => value) ?? [];

/** The names of classes for an element that has no other tokens. */
function siteTokens(tag, className, rule) {
  const own = classesOf(className).map(siteToken);
  // A span is inline until a class says otherwise. One for a wide page only leaves it inline.
  const displayed = own.some((token) => displayOf(rule(token)).length && !rule(token).from);
  return [siteToken('*'), ...(tag === 'span' && !displayed ? [siteToken('inline')] : []), ...own];
}

/** An item of a flex or grid container is never inline. */
const blockify = (child) => ({
  ...child,
  tokens: child.tokens?.filter((token) => token !== siteToken('inline')),
});
/** Whether a box is a flex or grid container whenever it shows. */
function isContainer(tokens, rule) {
  const shown = tokens.flatMap((token) => displayOf(rule(token))).filter((name) => name !== 'none');
  return shown.length > 0 && shown.every((name) => /^(inline-)?(flex|grid)$/.test(name));
}

/**
 * The value of a condition for the props of a demo. Undefined when it also depends on something
 * that the demo does not say.
 */
function holds(expr, props) {
  if (expr.kind === 'lit') return expr.value.value;
  if (expr.kind === 'prop') return props.get(expr.id);
  if (expr.kind === 'unary' && expr.op === 'not') {
    const value = holds(expr.value, props);
    return value === undefined ? undefined : !value;
  }
  if (expr.kind !== 'bin') return undefined;
  const [left, right] = [holds(expr.left, props), holds(expr.right, props)];
  const decides = { and: false, or: true }[expr.op];
  if (decides !== undefined) {
    if (left === decides || right === decides) return decides;
    return left === undefined || right === undefined ? undefined : !decides;
  }
  if (expr.op !== 'eq' || left === undefined || right === undefined) return undefined;
  return left === right;
}

/**
 * The neutral line around a part that shows glass. The edge of the glass takes its place on the Web,
 * and the native glass has no word for it yet.
 */
function lineOnGlass(component, given, dynamic, rule) {
  const glass = component.capabilities.filter(({ kind }) => kind === 'material-rule');
  if (!glass.length) return undefined;
  const props = new Map(
    dynamic ? [] : component.props.map((prop) => [prop.id, given[prop.name] ?? prop.default?.value])
  );
  const bodyOf = (id) => component.behaviors.find(({ binding }) => binding.id === id)?.body;
  const may = (id) => {
    const [only, ...more] = bodyOf(id) ?? [];
    return more.length || only?.kind !== 'return' || holds(only.value, props) !== false;
  };
  const shown = ({ inputs }) => inputs.every(({ name, fn }) => name !== 'when' || may(fn));
  if (!glass.some(shown)) return undefined;
  return component.capabilities
    .filter(shown)
    .flatMap(({ inputs }) =>
      inputs
        .filter(({ name }) => name === 'style')
        .flatMap(({ fn }) => JSON.stringify(bodyOf(fn) ?? '').match(/"[^"]+"/g) ?? [])
    )
    .map((token) => token.slice(1, -1))
    .find((token) =>
      rule(token)?.declarations.some(
        ([property, value]) => property === 'border-color' && value === 'var(--pui-border)'
      )
    );
}

/** The children take the place of a box with only `contents`, as in CSS. */
const isContents = (className) => classesOf(className).join() === 'contents';
const flatten = (plan) => (plan.kind === 'box' && plan.contents ? plan.children : [plan]);

function planNode(node, context) {
  if (typeof node === 'string') return { kind: 'text', text: node };
  if (node.kind === 'text') return { kind: 'text', text: node.text };
  const around = new Set([...context.around, ...classesOf(node.className)]);
  const children = (node.children ?? []).flatMap((child) =>
    flatten(planNode(child, { ...context, around }))
  );
  const ref = context.setup ? node.ref : undefined;
  if (node.kind === 'box') {
    for (const feature of ['dynamicChildren', 'materialStage'])
      if (node[feature]) refuse(`A box with ${feature} has no native equivalent yet.`);
    const attrs = node.attrs ?? {};
    for (const [name, value] of Object.entries(attrs))
      if (!name.startsWith('data-') && !ATTRIBUTES[name]?.includes(value))
        refuse(`A box with ${name}="${value}" has no native equivalent yet.`);
    if (node.tag === 'a') refuse('A link has no native equivalent yet.');
    if (ref) {
      if (children.every(({ kind }) => kind === 'text'))
        context.texts[ref] = children.map(({ text }) => text).join('');
    }
    const tokens = [
      ...siteTokens(node.tag, node.className, context.rule),
      ...pageTokens(attrs, context.around),
    ];
    return {
      kind: 'box',
      tokens,
      contents:
        isContents(node.className) &&
        !ref &&
        Object.keys(attrs).every((name) => name.startsWith('data-')),
      children: isContainer(tokens, context.rule) ? children.map(blockify) : children,
      ref: ref in context.texts ? ref : undefined,
      live: attrs.role === 'status' || 'aria-live' in attrs,
      hidden: attrs['aria-hidden'] === 'true',
    };
  }
  for (const feature of ['associations', 'surfaceStyle'])
    if (node[feature]) refuse(`A part with ${feature} has no native equivalent yet.`);
  const part = context.parts.get(node.prototypeId);
  if (!part) refuse(`${node.prototypeId}: no public part has this name.`);
  const { reason } = part[context.target];
  if (reason) refuse(reason);
  const { component } = part;
  const slot = hasSlot(component.view);
  if (children.length && !slot) refuse(`${node.prototypeId} takes no content.`);
  const props = planProps(node, component, Boolean(ref));
  if (ref) context.props[ref] = props.map(({ name }) => name);
  context.used.add(part);
  // A part without tokens has no box of its own that could take the classes.
  const styled = part.tokens.length > 0;
  const displayed = part.tokens.some((token) => displayOf(context.rule(token)).length > 0);
  // The root element is inline when it is a span and the part gives it no other display.
  const tag = displayed ? undefined : (node.rootTag ?? component.view.tag);
  const tokens = siteTokens(tag, node.className, context.rule);
  // Only the root of such a part has tokens, so they say what lays out the content.
  const single = component.view.children?.every(({ kind }) => kind === 'slot');
  const container = single && isContainer([...part.tokens, ...tokens], context.rule);
  return {
    kind: 'part',
    id: node.prototypeId,
    module: moduleName(node.prototypeId),
    type: typeName(node.prototypeId),
    slot,
    // The tokens of a part win over the `*` rule. A root without style is still a block.
    tokens: styled ? tokens.slice(1) : isContents(node.className) ? [] : tokens,
    styled,
    construction: part[context.target].construction,
    ref,
    material: component.capabilities.some(({ kind }) => kind === 'material'),
    lined: lineOnGlass(component, node.props ?? {}, Boolean(ref), context.rule),
    props,
    listens: Boolean(component.connections?.length),
    writes: hasOwnText(component),
    focuses: component.capabilities.some(({ kind }) => kind === 'focus'),
    own: part.tokens,
    children: container ? children.map(blockify) : children,
    signals: component.signals.map(({ name, type }) => ({ name, type: shape(component, type) })),
  };
}

/** Runs the setup against an engine that keeps nothing. Everything it names has to exist. */
function checkSetup(spec, { texts, props }) {
  const source = spec.setup.toString();
  for (const [, name] of source.matchAll(/\bapi\??\.(\w+)/g))
    if (name !== 'setProps')
      refuse(`setup() uses api.${name}, which a native preview does not have.`);
  for (const [, ref, name] of source.matchAll(/\brefs\.(\w+)[!?]?\.(\w+)/g))
    if (!['textContent', 'ownerDocument'].includes(name))
      refuse(`setup() uses refs.${ref}.${name}, which a native preview does not have.`);
  const engine = {
    setText() {},
    setProps(ref, json) {
      for (const name of Object.keys(JSON.parse(json)))
        if (!props[ref]?.includes(name))
          refuse(`setup() sets ${name} of ${ref}, which a native preview does not have.`);
    },
  };
  try {
    const bridge = createBridge({ texts, document: { documentElement: { lang: 'en' } }, engine });
    spec.setup(bridge.context);
  } catch (error) {
    refuse(error.message);
  }
}

/**
 * A class that takes the pointer away from a part with listeners. The listeners of a part are around
 * its style on Flutter, so there only a box around the part can do it. GPUI cannot do it at all.
 */
function excluded(node, table, target) {
  const listens = (at) => at.listens || (target === 'gpui' && at.children?.some(listens));
  const own = node.tokens?.find((token) => table[token].set.pointerEvents === 'none');
  if (own && listens(node)) return own;
  return node.children?.map((child) => excluded(child, table, target)).find(Boolean);
}

/** A class that hides a part with input. The focus and the keys of a Flutter part are around its style. */
function hiddenInput(node, table) {
  const hides = node.tokens?.find((token) => table[token].set.display === 'none');
  if (hides && (node.listens || node.focuses)) return hides;
  return node.children?.map((child) => hiddenInput(child, table)).find(Boolean);
}

/** A ring in the colour of the text. GPUI needs the colour itself. */
function uncoloured(node, table) {
  const sets = (node.tokens ?? []).map((token) => table[token].set);
  const at = sets.findIndex((set) => set.ringWidth);
  const colours = [...sets, ...(node.own ?? []).map((token) => table[token].set)];
  if (at >= 0 && !colours.some((set) => 'ringColor' in set || 'ringFallback' in set))
    return node.tokens[at];
  return node.children?.map((child) => uncoloured(child, table)).find(Boolean);
}

/**
 * A class that moves or scales a box which another token transforms too. A class of the site sets
 * `translate` and `scale`, around the `transform` of a part, and a native box has one of each.
 */
function transformedTwice(node, table) {
  const having = (tokens = [], ...names) =>
    tokens.find((token) => names.some((name) => name in table[token].set));
  const moves = having(node.tokens, 'translateX', 'translateY');
  const scales = having(node.tokens, 'scaleX', 'scaleY');
  if (
    moves &&
    (having(node.tokens, 'rotate') || having(node.own, 'rotate', 'translateX', 'translateY'))
  )
    return moves;
  if (scales && having(node.own, 'translateX', 'translateY', 'scaleX', 'scaleY')) return scales;
  return node.children?.map((child) => transformedTwice(child, table)).find(Boolean);
}

/** A token that changes the letters of a text which a part inside it writes by itself. */
function rewritten(node, table, target) {
  const find = (at, name, around) => {
    const last =
      (at.tokens ?? [])
        .filter((token) => name in table[token].set)
        .sort((a, b) => table[a].order - table[b].order)
        .at(-1) ?? around;
    if (last && at.writes && !['none', '0,0'].includes(`${table[last].set[name]}`)) return last;
    return at.children?.map((child) => find(child, name, last)).find(Boolean);
  };
  return (
    find(node, 'textTransform') ?? (target === 'gpui' ? find(node, 'letterSpacing') : undefined)
  );
}

/** A class that clips a part with input away. A GPUI box still takes the pointer then. */
function clippedInput(node, table, around) {
  const clips = node.tokens?.find((token) => table[token].set.clip) ?? around;
  if (clips && node.listens) return clips;
  return node.children?.map((child) => clippedInput(child, table, clips)).find(Boolean);
}

/** The neutral line of a glass part anywhere in the demo. */
const lined = (node) => node.lined ?? node.children?.map(lined).find(Boolean);

/** The longhands of a box or a part, with the classes of the demo over the tokens of the part. */
function longhandsOf(node, table) {
  const sets = [node.own, node.tokens].flatMap((tokens = []) =>
    tokens
      .map((token) => ({ token, ...table[token] }))
      .sort((a, b) => a.order - b.order)
      .flatMap(({ token, set }) =>
        Object.entries(set).map(([name, value]) => [name, { token, value }])
      )
  );
  return new Map(sets);
}

const isLong = (value) =>
  Array.isArray(value) ? value.some((part) => part !== 0) : Boolean(value);

/**
 * A margin at the edge of a block that CSS moves out of the block. The container of a flex or grid
 * item keeps it inside, as a native container does.
 */
function escapes(node, table, item = true) {
  const own = longhandsOf(node, table);
  const valueOf = (longhands, name) => longhands.get(name)?.value;
  const display = valueOf(own, 'display') ?? 'block';
  const open =
    display === 'block' &&
    !item &&
    valueOf(own, 'position') !== 'absolute' &&
    !['overflowX', 'overflowY'].some((name) => valueOf(own, name) === 'hidden');
  const flow = (node.children ?? []).filter(
    (child) =>
      child.kind === 'text' || valueOf(longhandsOf(child, table), 'position') !== 'absolute'
  );
  const edges = [
    ['Top', flow[0]],
    ['Bottom', isLong(valueOf(own, 'height')) ? undefined : flow.at(-1)],
  ];
  for (const [side, child] of open ? edges : []) {
    if (!child || child.kind === 'text') continue;
    if ([`padding${side}`, `border${side}Width`].some((name) => isLong(valueOf(own, name))))
      continue;
    const inner = longhandsOf(child, table);
    if ((valueOf(inner, 'display') ?? '').startsWith('inline')) continue;
    const margin = inner.get(`margin${side}`);
    if (margin && margin.value !== 'auto' && isLong(margin.value)) return margin.token;
  }
  const items = /(flex|grid)$/.test(display);
  return node.children?.map((child) => escapes(child, table, items)).find(Boolean);
}

/**
 * A token that places its box by the nearest positioned box when that is not the parent. A native
 * container places only its own children.
 */
function misplaced(node, table, target, parent = false) {
  const tokens = [...(node.tokens ?? []), ...(node.own ?? [])];
  const longhand = (name, test) => tokens.find((token) => test(table[token].set[name]));
  const isSet = (value) => Array.isArray(value);
  const absolute = longhand('position', (value) => value === 'absolute');
  const placed =
    ['top', 'right', 'bottom', 'left'].some((name) => longhand(name, isSet)) ||
    ['width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight'].some((name) =>
      longhand(name, (value) => isSet(value) && value[1] !== 0)
    );
  if (absolute && placed && !parent) return absolute;
  // A node without tokens has no box, so what is around it stays the parent.
  const positioned = tokens.length
    ? Boolean(longhand('position', (value) => value === 'relative' || value === 'absolute'))
    : parent;
  return node.children?.map((child) => misplaced(child, table, target, positioned)).find(Boolean);
}

const TEXT =
  /^(color|opacity|fontSize|fontWeight|fontFamily|fontStyle|fontVariantNumeric|lineHeight|letterSpacing|textTransform|textDecoration|textAlign|whiteSpace|display|border\w*Color)$/;

/**
 * An inline box that is more than the one text of its block. The others get `inline`, and GPUI
 * gives them the line of the block.
 */
function outOfLine(node, table) {
  for (const child of node.children ?? []) {
    const own = [...(child.tokens ?? []), ...(child.own ?? [])];
    const inline = child.tokens?.find((token) => table[token].set.display === 'inline');
    if (!inline) continue;
    const plain =
      node.children.length === 1 &&
      child.children.every(({ kind }) => kind === 'text') &&
      (child.kind === 'box' || child.construction.accepts.includes('style_projection')) &&
      own.every((token) => {
        const { set } = table[token];
        return (
          Object.keys(set).every((name) => TEXT.test(name)) &&
          (set.display ?? 'inline') === 'inline'
        );
      });
    if (!plain) return inline;
    child.inline = true;
  }
  return node.children?.map((child) => outOfLine(child, table)).find(Boolean);
}

/** A class that moves a box which another one places. GPUI has only the insets for both. */
function movedTwice(node, table) {
  const own = [...(node.tokens ?? []), ...(node.own ?? [])];
  const sets = own.map((token) => table[token].set);
  const moves = own.find((_, at) => 'translateX' in sets[at] || 'translateY' in sets[at]);
  const places = sets.some(
    (set) =>
      set.position === 'absolute' ||
      ['top', 'right', 'bottom', 'left'].some((side) => Array.isArray(set[side]))
  );
  if (moves && places) return moves;
  return node.children?.map((child) => movedTwice(child, table)).find(Boolean);
}

/** The plans of `demos` for one target, the parts and styles they use, and the reasons of the rest. */
export function planDemos(target, demos, parts) {
  const rule = createRules([
    'inline',
    ...classesOf(STAGE),
    ...[...demos.values()].flatMap(({ spec }) =>
      [...nodes(spec.root)].flatMap(({ className }) => classesOf(className))
    ),
  ]);
  const reasons = new Map();
  const planned = [];
  for (const { id, file, spec } of demos.values()) {
    const context = {
      target,
      parts,
      rule,
      setup: spec.setup,
      texts: {},
      props: {},
      used: new Set(),
      around: new Set(),
    };
    try {
      const root = planNode({ kind: 'box', className: STAGE, children: [spec.root] }, context);
      if (spec.setup) checkSetup(spec, context);
      const theme = [...context.used]
        .map(({ library }) => library)
        .find((name) => nativeThemes[name]);
      planned.push({
        id,
        file,
        root,
        setup: Boolean(spec.setup),
        texts: context.texts,
        theme: theme ?? 'shadcn',
        used: context.used,
      });
    } catch (error) {
      if (!(error instanceof Unavailable)) throw error;
      reasons.set(id, error.message);
    }
  }
  const tokens = ({ root, used }) => {
    const out = new Set([...used].flatMap((part) => part.tokens));
    (function visit(node) {
      for (const token of node.tokens ?? []) out.add(token);
      node.children?.forEach(visit);
    })(root);
    return out;
  };
  const styles = {};
  const accepted = [];
  for (const [theme, group] of Map.groupBy(planned, (demo) => demo.theme)) {
    const lower = (all) =>
      stylesFor(target, lowerNativeStyles(all, { rule, themes: nativeThemes[theme] }));
    const all = lower(group.flatMap((demo) => [...tokens(demo)]));
    const drawn = group.filter((demo) => {
      const token = [...tokens(demo)].find((name) => all.rejected.has(name));
      const [located] = [...demo.used].flatMap(({ component }) =>
        nativeStyleDiagnostics(component, all, target)
      );
      const name = target === 'gpui' ? 'GPUI' : 'Flutter';
      const checks = [
        [excluded, 'a native target cannot take the input of this part away.'],
        [rewritten, `${name} does not change the letters of a part's own text.`],
        [lined, `${name} cannot put the edge of glass in place of this line yet.`],
        [transformedTwice, 'a native box has one transform, and another token states it too.'],
        [misplaced, 'a native box is placed in its parent, which has no position here.'],
        ...(target === 'gpui'
          ? [
              [uncoloured, `${name} needs a colour for a ring.`],
              [outOfLine, `${name} draws an inline box only as the one text of a block.`],
              [movedTwice, `${name} cannot move a box that has a place of its own.`],
              [
                (root, table) => clippedInput(root, table),
                `${name} cannot take the input of a clipped part away.`,
              ],
            ]
          : [
              [
                (root, table) => escapes(root, table),
                'a native block keeps the margins of its first and last child inside.',
              ],
              [hiddenInput, `${name} cannot take the input of a hidden part away.`],
            ]),
      ];
      // A class can hold in one colour scheme only.
      for (const [check, reason] of token || located ? [] : checks)
        for (const table of [all.light, all.dark]) {
          const found = check(demo.root, table, target);
          if (!found) continue;
          reasons.set(demo.id, `${found.replace('~', '')}: ${reason}`);
          return false;
        }
      if (!token && !located) return true;
      reasons.set(
        demo.id,
        located ? reasonOf(located) : `${token.replace('~', '')}: ${all.rejected.get(token)}`
      );
      return false;
    });
    if (!drawn.length) continue;
    accepted.push(...drawn);
    const table = lower(drawn.flatMap((demo) => [...tokens(demo)]));
    styles[theme] = { ...table, fonts: themeFonts(theme) };
    // The cascade of the site's classes. A part resolves its own tokens at run time.
    for (const { root } of drawn)
      (function sort(node) {
        node.tokens?.sort((a, b) => table.light[a].order - table.light[b].order);
        node.children?.forEach(sort);
      })(root);
  }
  return {
    demos: accepted,
    styles,
    reasons,
    used: new Set(accepted.flatMap(({ used }) => [...used])),
  };
}
