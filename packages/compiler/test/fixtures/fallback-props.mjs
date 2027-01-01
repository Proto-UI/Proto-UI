/** Prototypes whose props recover from empty input, and one whose props do not. */
export const FALLBACK_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'fallback-subject',
    setup(def) {
      const props = def.props.define({
        size: {
          type: 'enum',
          options: ['xs', 'sm', 'base', 'lg', 'xl'],
          default: 'base',
          empty: 'fallback',
        },
        active: {
          type: 'boolean',
          default: false,
          empty: 'fallback',
        },
        label: {
          type: 'string',
          default: 'default-label',
          empty: 'fallback',
        },
        count: {
          type: 'number',
          default: 10,
          empty: 'fallback',
        },
      });
      const sizeChanges = def.state.define<number>('sizeChanges', { initialize: () => 0 });
      const clicks = def.state.define<number>('clicks', { initialize: () => 0 });
      def.observe(
        props.size,
        def.action('onSizeChange', (run) => {
          run.set(sizeChanges, run.get(sizeChanges) + 1);
        })
      );
      def.expose.action(
        'bump',
        def.action('bump', (run) => {
          run.set(clicks, run.get(clicks) + 1);
        })
      );
      const summary = def.derive<string>(
        'summary',
        (read) =>
          read.get(props.size) +
          '|' +
          (read.get(props.active) ? 'true' : 'false') +
          '|' +
          read.get(props.label) +
          '|' +
          (read.get(props.count) === 10 ? '10' : read.get(props.count) === 42 ? '42' : 'other')
      );
      def.expose.state('size', props.size);
      def.expose.state('active', props.active);
      def.expose.state('label', props.label);
      def.expose.state('count', props.count);
      def.expose.state('sizeChanges', sizeChanges);
      def.expose.state('clicks', clicks);
      return (r) => r.el('span', {}, [r.get(summary)]);
    },
  });
`;

export const STRICT_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'strict-subject',
    setup(def) {
      const props = def.props.define({
        size: {
          type: 'enum',
          options: ['sm', 'base', 'lg'],
          default: 'base',
        },
        count: {
          type: 'number',
          default: 1,
        },
      });
      def.expose.state('size', props.size);
      def.expose.state('count', props.count);
      return (r) => r.el('span', {}, [r.get(props.size)]);
    },
  });
`;

export const MIXED_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'mixed-subject',
    setup(def) {
      const props = def.props.define({
        size: {
          type: 'enum',
          options: ['sm', 'base', 'lg'],
          default: 'base',
          empty: 'fallback',
        },
        strictFlag: {
          type: 'boolean',
          default: false,
        },
      });
      def.expose.state('size', props.size);
      def.expose.state('strictFlag', props.strictFlag);
      return (r) => r.el('span', {}, [r.get(props.size)]);
    },
  });
`;

export const CONSTRAINED_FALLBACK_SOURCE = `
  import { definePrototype } from '@proto.ui/core/authoring';

  export default definePrototype({
    name: 'constrained-fallback',
    setup(def) {
      const props = def.props.define({
        level: {
          type: 'number',
          default: 50,
          constraints: { min: 0, max: 100, step: 10 },
          empty: 'fallback',
        },
        range: {
          type: 'number-list',
          default: [20, 80],
          constraints: { min: 0, max: 100, sorted: 'asc', minLength: 2 },
          empty: 'fallback',
        },
      });
      def.expose.state('level', props.level);
      def.expose.state('range', props.range);
      return (r) => r.el('div', {}, ['Range']);
    },
  });
`;

/** Numbers that the host may also give as null: one that may be left out, and one with a default. */
export const NULLABLE_PROPS = `
  amount: { type: 'number', optional: true, empty: 'accept' },
  bound: { type: 'number', default: 0, empty: 'accept' },
`;
export const NULLABLE_TEXT = `
  const amounts = def.derive<string>('amounts', (read) => {
    const amount = read.get(props.amount);
    const bound = read.get(props.bound);
    const first =
      amount.kind === 'omitted'
        ? 'omitted'
        : amount.value === null
          ? 'null'
          : text.fromNumber(amount.value);
    return first + '|' + (bound === null ? 'null' : text.fromNumber(bound));
  });
`;
/** What the host gives, step by step, and what the part then reads. */
export const NULLABLE_STEPS = [
  [{ amount: NaN, bound: NaN }, 'omitted|0'],
  [{ amount: null, bound: null }, 'null|null'],
  [{ amount: NaN, bound: 'x' }, 'null|null'],
  [{ amount: 5, bound: 2 }, '5|2'],
  [{ amount: Infinity, bound: -Infinity }, '5|2'],
  [{ amount: null, bound: null }, 'null|null'],
  [{ amount: undefined, bound: undefined }, 'omitted|0'],
  [{ amount: 0, bound: 7 }, '0|7'],
];
export const NULLABLE_SOURCE = `
  import { definePrototype, text } from '@proto.ui/core/authoring';
  export default definePrototype({
    name: 'nullable-numbers',
    setup(def) {
      const props = def.props.define({${NULLABLE_PROPS}});
      ${NULLABLE_TEXT}
      const held = def.state.define<number | null>('held', { initialize: () => 1 });
      def.expose.state('held', held);
      def.expose.action(
        'hold',
        def.action<[number | null], number>('hold', (run, next) => {
          run.set(held, next);
          if (next === null) return -1;
          return next + 1;
        })
      );
      return (r) => r.el('span', {}, [r.get(amounts)]);
    },
  });
`;
