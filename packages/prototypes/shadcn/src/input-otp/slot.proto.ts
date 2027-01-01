import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpSlot } from '@proto.ui/prototypes-base/input-otp/slot/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { INPUT_OTP_INVALID } from './visual';

/** Source .cn-input-otp-slot; endpoints support both full-code defaults and explicit split groups. */
const SLOT_SURFACE = {
  vega: 'size-9 border-y border-r border-input bg-transparent text-sm shadow-xs transition-all',
  nova: 'size-8 border-y border-r border-input bg-transparent text-sm transition-all',
  maia: 'size-9 border-y border-r border-input bg-input/30 text-sm transition-all',
  lyra: 'size-8 border-y border-r rounded-none border-input bg-transparent text-xs transition-all',
  mira: 'size-7 border-y border-r border-input bg-input/20 text-xs leading-relaxed transition-all',
  luma: 'size-9 border-y border-r border-input bg-input/50 text-sm transition-all',
  sera: 'size-10 border rounded-none border-transparent border-b-input bg-transparent text-sm transition-[color,border-color]',
  rhea: 'size-8 border-y border-r border-input bg-input/50 text-sm transition-[color,box-shadow] duration-200',
  'new-york-v4':
    'size-9 border-y border-r border-input bg-transparent text-sm shadow-xs transition-all',
} as const;
const SLOT_FIRST = {
  vega: 'border-l rounded-l-md',
  nova: 'border-l rounded-l-lg',
  maia: 'border-l rounded-l-[var(--pui-radius-4xl)]',
  lyra: 'border-l',
  mira: 'border-l rounded-l-md',
  luma: 'border-l rounded-l-[var(--pui-radius-3xl)]',
  sera: 'rounded-none',
  rhea: 'border-l rounded-l-[var(--pui-radius-2xl)]',
  'new-york-v4': 'border-l rounded-l-md',
} as const;
const SLOT_LAST = {
  vega: 'rounded-r-md',
  nova: 'rounded-r-lg',
  maia: 'rounded-r-[var(--pui-radius-4xl)]',
  lyra: 'rounded-none',
  mira: 'rounded-r-md',
  luma: 'rounded-r-[var(--pui-radius-3xl)]',
  sera: 'rounded-none',
  rhea: 'rounded-r-[var(--pui-radius-2xl)]',
  'new-york-v4': 'rounded-r-md',
} as const;
const SLOT_ACTIVE = {
  vega: 'z-10 border-ring ring-3 ring-ring/50',
  nova: 'z-10 border-ring ring-3 ring-ring/50',
  maia: 'z-10 border-ring ring-3 ring-ring/50',
  lyra: 'z-10 border-ring ring-1 ring-ring/50',
  mira: 'z-10 border-ring ring-2 ring-ring/30',
  luma: 'z-10 border-ring ring-3 ring-ring/30',
  sera: 'z-10 border-b-ring',
  rhea: 'z-10 border-ring ring-3 ring-ring/30',
  'new-york-v4': 'z-10 border-ring ring-3 ring-ring/50',
} as const;
const SLOT_INVALID = {
  vega: 'border-destructive',
  nova: 'border-destructive',
  maia: 'border-destructive',
  lyra: 'border-destructive',
  mira: 'border-destructive',
  luma: 'border-destructive',
  sera: 'border-b-destructive',
  rhea: 'border-destructive',
  'new-york-v4': 'border-destructive',
} as const;
const SLOT_ACTIVE_INVALID = {
  vega: 'z-10 border-destructive ring-3 ring-destructive/20',
  nova: 'z-10 border-destructive ring-3 ring-destructive/20',
  maia: 'z-10 border-destructive ring-3 ring-destructive/20',
  lyra: 'z-10 border-destructive ring-1 ring-destructive/20',
  mira: 'z-10 border-destructive ring-2 ring-destructive/20',
  luma: 'z-10 border-destructive ring-3 ring-destructive/20',
  sera: 'z-10 border-b-destructive',
  rhea: 'z-10 border-destructive ring-3 ring-destructive/20',
  'new-york-v4': 'z-10 border-destructive ring-3 ring-destructive/20',
} as const;

export default definePrototype({
  name: 'shadcn-input-otp-slot',
  setup(def) {
    const slot = asInputOtpSlot();
    const style = setupShadcnStyleSelection04(def, 'nova');
    const props = def.props.define({
      invalid: { type: 'boolean', default: false, empty: 'fallback' },
      first: { type: 'boolean', optional: true, empty: 'fallback' },
      last: { type: 'boolean', optional: true, empty: 'fallback' },
    });
    const shown = def.context.consumeOptional(INPUT_OTP_INVALID);
    const colorScheme = def.meta.preference('preference.colorScheme');
    const motion = def.meta.preference('preference.reducedMotion');
    const invalid = def.derive<boolean>('slotInvalid', (read) => {
      const value = read.get(shown);
      return read.get(props.invalid) || (value.kind === 'some' && value.value);
    });
    const first = def.derive<boolean>('slotStarts', (read) => {
      const given = read.get(props.first);
      return given.kind === 'present' ? given.value : read.get(slot.first);
    });
    const last = def.derive<boolean>('slotEnds', (read) => {
      const given = read.get(props.last);
      return given.kind === 'present' ? given.value : read.get(slot.last);
    });
    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex shrink-0 items-center justify-center tabular-nums text-foreground outline-none'
      ),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({ when: (read) => read.get(style) === profile, style: tw(SLOT_SURFACE[profile]) });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(first),
        style: tw(SLOT_FIRST[profile]),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(last),
        style: tw(SLOT_LAST[profile]),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(slot.active) && !read.get(invalid),
        style: tw(SLOT_ACTIVE[profile]),
      });
      def.rule({
        when: (read) => read.get(style) === profile && !read.get(slot.active) && read.get(invalid),
        style: tw(SLOT_INVALID[profile]),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(slot.active) && read.get(invalid),
        style: tw(SLOT_ACTIVE_INVALID[profile]),
      });
    }
    def.rule({
      when: (read) =>
        read.get(style) === 'sera' && read.get(invalid) && read.get(colorScheme) === 'dark',
      style: tw('border-b-destructive/50'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'sera' &&
        read.get(invalid) &&
        read.get(slot.active) &&
        read.get(colorScheme) === 'dark',
      style: tw('ring-destructive/40'),
    });
    // Sera is a line without a surface.
    const filled = def.derive<boolean>(
      'slotFilledSurface',
      (read) =>
        read.get(style) === 'maia' || read.get(style) === 'luma' || read.get(style) === 'rhea'
    );
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark' && read.get(filled),
      style: tw('bg-input/50'),
    });
    def.rule({
      when: (read) =>
        read.get(colorScheme) === 'dark' && !read.get(filled) && read.get(style) !== 'sera',
      style: tw('bg-input/30'),
    });
    def.rule({ when: (read) => read.get(slot.disabled), style: tw('cursor-not-allowed') });
    def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
    return (r) => r.el('div', {}, [r.get(slot.character)]);
  },
});
