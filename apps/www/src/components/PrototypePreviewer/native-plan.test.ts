// @vitest-environment node
import { expect, it } from 'vitest';
import { planDemos } from '../../../scripts/native-preview/plan.mjs';
import { themeFonts } from '../../../scripts/native-preview/styles.mjs';

/** The tokens go through the library vocabulary, as those of a real demo do. */
function reasonsOf(target: string, tokens: string[]) {
  const demos = new Map(
    tokens.map((className) => [
      className,
      { id: className, file: '', spec: { root: { kind: 'box', className } } },
    ])
  );
  return Object.fromEntries(planDemos(target, demos, new Map()).reasons);
}

it('leaves out a demo with a token that the renderer of the target does not draw', () => {
  const common = ['p-2', 'flex', 'items-center', 'w-full', 'cursor-pointer', 'shrink-0'];
  const layout = ['absolute', 'top-0', 'overflow-hidden', 'flex-1', 'self-start'];
  const flutter = reasonsOf('flutter', [...common, ...layout, 'scale-95', 'bg-fixed']);
  expect(Object.keys(flutter)).toEqual(['bg-fixed']);
  const gpui = reasonsOf('gpui', [...common, ...layout, 'scale-95', 'w-fit']);
  expect(Object.keys(gpui).sort()).toEqual(['scale-95', 'w-fit']);
  expect(gpui['scale-95']).toMatch(/^scale-95: GPUI does not draw /);
  const ring = reasonsOf('flutter', ['ring-2 ring-offset-2 ring-inset', 'inset-ring-2']);
  expect(ring).toEqual({ 'inset-ring-2': expect.stringMatching(/--tw-inset-ring-shadow/) });
  const transforms = ['translate-x-4 rotate-90', 'translate-x-4 scale-95', 'rotate-90'];
  expect(Object.keys(reasonsOf('flutter', transforms))).toEqual([transforms[0]]);
});

it('leaves out a demo whose absolute box belongs to a box around its parent', () => {
  const nested = (outer: string, inner: string, child = 'absolute right-0') => ({
    kind: 'box',
    className: outer,
    children: [{ kind: 'box', className: inner, children: [{ kind: 'box', className: child }] }],
  });
  const demos = Object.entries({
    parent: nested('p-2', 'relative'),
    far: nested('relative', 'p-2'),
    unplaced: nested('relative', 'p-2', 'absolute'),
  });
  for (const target of ['flutter', 'gpui']) {
    const plans = planDemos(
      target,
      new Map(demos.map(([id, root]) => [id, { id, file: '', spec: { root } }])),
      new Map()
    );
    expect([...plans.reasons.keys()]).toEqual(['far']);
    expect(plans.reasons.get('far')).toMatch(/^absolute: /);
  }
});

it('takes an inline box on GPUI only as the one text of a block', () => {
  const text = (className: string) => ({ kind: 'box', className, children: ['x'] });
  const roots = {
    one: { kind: 'box', children: [text('inline text-xs')] },
    two: { kind: 'box', children: [text('inline'), text('inline')] },
    padded: { kind: 'box', children: [text('inline p-2')] },
    moved: { kind: 'box', children: [text('translate-y-1')] },
    placed: { kind: 'box', className: 'relative', children: [text('absolute translate-y-1')] },
  };
  const demos = Object.entries(roots).map(([id, root]) => [id, { id, file: '', spec: { root } }]);
  const { reasons } = planDemos('gpui', new Map(demos as never), new Map());
  expect(Object.fromEntries(reasons)).toEqual({
    two: 'inline: GPUI draws an inline box only as the one text of a block.',
    padded: 'inline: GPUI draws an inline box only as the one text of a block.',
    placed: 'translate-y-1: GPUI cannot move a box that has a place of its own.',
  });
});

it('puts a part with a span as its root on a line', () => {
  const part = (tokens: string[]) => ({
    id: 'part',
    tokens,
    component: {
      props: [],
      signals: [],
      capabilities: [],
      behaviors: [],
      components: [],
      view: { kind: 'element', tag: 'span', children: [] },
    },
    flutter: { construction: {} },
  });
  const tokensOf = (tokens: string[]) => {
    const root = { kind: 'box', children: [{ kind: 'proto', prototypeId: 'part' }] };
    const spec = { root };
    const demos = new Map([['demo', { id: 'demo', file: '', spec }]]);
    const { demos: planned } = planDemos('flutter', demos, new Map([['part', part(tokens)]]));
    return planned[0].root.children[0].children[0].tokens;
  };
  expect(tokensOf(['p-2'])).toEqual(['~inline']);
  expect(tokensOf(['flex'])).toEqual([]);
});

it('leaves out a part with listeners whose own class takes its input or itself away', () => {
  const listener = {
    id: 'part',
    tokens: [],
    component: {
      props: [],
      signals: [],
      capabilities: [],
      behaviors: [],
      components: [],
      connections: [{}],
      view: { kind: 'element', tag: 'div', children: [] },
    },
    flutter: { construction: {} },
    gpui: { construction: {} },
  };
  const none = 'pointer-events-none';
  const part = { kind: 'proto', prototypeId: 'part' };
  const roots = {
    own: { kind: 'box', children: [{ ...part, className: none }] },
    around: { kind: 'box', className: none, children: [part] },
    gone: { kind: 'box', children: [{ ...part, className: 'hidden' }] },
    dark: { kind: 'box', children: [{ ...part, className: 'dark:hidden' }] },
    clipped: { kind: 'box', className: 'sr-only', children: [part] },
  };
  const demos = new Map(
    Object.entries(roots).map(([id, root]) => [id, { id, file: '', spec: { root } }])
  );
  const left = (target: string) => [
    ...planDemos(target, demos, new Map([['part', listener]])).reasons.keys(),
  ];
  expect(left('flutter')).toEqual(['own', 'gone', 'dark']);
  expect(left('gpui')).toEqual(['own', 'around', 'clipped']);
});

it('leaves out a part that writes its own text inside a box that changes the letters', () => {
  const writer = {
    id: 'part',
    tokens: [],
    component: {
      props: [],
      signals: [],
      capabilities: [],
      behaviors: [],
      components: [],
      view: { kind: 'element', tag: 'div', children: [{ kind: 'text', value: 'x' }] },
    },
    flutter: { construction: {} },
  };
  const boxes = (inner: string) => ({
    kind: 'box',
    className: 'uppercase',
    children: [
      { kind: 'box', className: inner, children: [{ kind: 'proto', prototypeId: 'part' }] },
    ],
  });
  const demos = new Map(
    Object.entries({
      upper: boxes('p-2'),
      plain: boxes('normal-case'),
      alone: { kind: 'box', children: [{ kind: 'proto', prototypeId: 'part' }] },
    }).map(([id, root]) => [id, { id, file: '', spec: { root } }])
  );
  const { reasons } = planDemos('flutter', demos, new Map([['part', writer]]));
  expect([...reasons.keys()]).toEqual(['upper']);
});

it('leaves out a margin that leaves its block, and a grid that grows with its content', () => {
  const block = (className: string, inner: string) => ({
    kind: 'box',
    children: [{ kind: 'box', className, children: [{ kind: 'box', className: inner }] }],
  });
  const roots = {
    first: block('bg-black', 'mt-2'),
    last: block('p-0', 'mb-2'),
    padded: block('p-2', 'my-2'),
    flex: block('flex', 'my-2'),
    side: block('pt-2', 'mt-2'),
    clear: block('overflow-hidden', 'my-2'),
    bare: block('grid grid-cols-[1fr_2rem]', ''),
    equal: block('grid grid-cols-2', ''),
  };
  const demos = Object.entries(roots).map(([id, root]) => [id, { id, file: '', spec: { root } }]);
  const { reasons } = planDemos('flutter', new Map(demos as never), new Map());
  expect([...reasons.keys()].sort()).toEqual(['bare', 'first', 'last']);
  expect(reasons.get('first')).toMatch(/^mt-2: a native block keeps /);
});

it('leaves out glass only while its own neutral line is around it', () => {
  const eq = (prop: string, value: string) => ({
    kind: 'bin',
    op: 'eq',
    left: { kind: 'prop', id: prop },
    right: { kind: 'lit', value: { kind: 'text', value } },
  });
  const fn = (id: string, value: unknown) => ({
    binding: { id },
    body: [{ kind: 'return', value }],
  });
  const component = {
    props: ['material', 'border'].map((name) => ({
      id: name,
      name,
      type: 'text',
      default: { kind: 'text', value: name === 'border' ? 'all' : 'opaque' },
    })),
    signals: [],
    behaviors: [
      fn('glass', eq('material', 'auto')),
      fn('around', eq('border', 'all')),
      fn('line', { kind: 'lit', value: { kind: 'tokens', values: ['border', 'border-border'] } }),
    ],
    capabilities: [
      { kind: 'material-rule', inputs: [{ name: 'when', fn: 'glass' }] },
      {
        kind: 'style-rule',
        inputs: [
          { name: 'when', fn: 'around' },
          { name: 'style', fn: 'line' },
        ],
      },
    ],
    components: [],
    view: { kind: 'element', tag: 'div', children: [] },
  };
  const part = { id: 'part', tokens: [], component, flutter: { construction: {} } };
  const props = {
    opaque: {},
    bare: { material: 'auto', border: 'none' },
    glass: { material: 'auto' },
  };
  const demos = Object.entries(props).map(([id, props]) => [
    id,
    { id, file: '', spec: { root: { kind: 'proto', prototypeId: 'part', props } } },
  ]);
  const { reasons } = planDemos('flutter', new Map(demos as never), new Map([['part', part]]));
  expect([...reasons.keys()]).toEqual(['glass']);
  expect(reasons.get('glass')).toMatch(/^border-border: Flutter cannot /);
});

it('leaves out a ring in the colour of the text on GPUI', () => {
  expect(reasonsOf('gpui', ['ring-2', 'ring-2 ring-black'])).toEqual({
    'ring-2': 'ring-2: GPUI needs a colour for a ring.',
  });
  expect(reasonsOf('flutter', ['ring-2'])).toEqual({});
});

it('keeps the offset, its colour and the side of a ring from the classes of a demo', () => {
  const className = 'ring-2 ring-inset ring-offset-2 ring-offset-black';
  const demos = new Map([
    ['ring', { id: 'ring', file: '', spec: { root: { kind: 'box', className } } }],
  ]);
  const { styles } = planDemos('flutter', demos, new Map());
  const table = styles.shadcn.light;
  const sets = className.split(' ').map((name) => table[`~${name}`]);
  expect(
    Object.assign({}, ...sets.toSorted((a, b) => a.order - b.order).map(({ set }) => set))
  ).toEqual({
    ringWidth: 2,
    ringInset: 1,
    ringOffsetWidth: 2,
    ringOffsetColor: 0xff000000,
  });
});

it('takes the first font of a theme that the engines carry, by its whole name', () => {
  expect(themeFonts('brutalist')).toEqual({ sans: 'DM Sans', mono: 'Space Mono' });
  expect(themeFonts('liquid-glass')).toEqual({ sans: 'Inter', mono: 'Geist Mono' });
  expect(themeFonts('duostrap')).toEqual({ sans: 'Inter', mono: 'Geist Mono' });
});
