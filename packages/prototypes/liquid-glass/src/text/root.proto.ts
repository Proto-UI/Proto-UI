import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTextRoot } from '@proto.ui/prototypes-base/text/proto';

// iOS text styles at the default size, Large, from Apple's Typography page:
// Caption 1, Subhead, Body, Title 3, Title 2, Title 1 and Large Title, then two
// display sizes of our own, because iOS has no larger text style.
const SIZES = [
  { size: 'xs', font: 'text-[0.75rem]', line: 'leading-[1rem]' },
  { size: 'sm', font: 'text-[0.9375rem]', line: 'leading-[1.25rem]' },
  { size: 'base', font: 'text-[1.0625rem]', line: 'leading-[1.375rem]' },
  { size: 'lg', font: 'text-[1.25rem]', line: 'leading-[1.5625rem]' },
  { size: 'xl', font: 'text-[1.375rem]', line: 'leading-[1.75rem]' },
  { size: '2xl', font: 'text-[1.75rem]', line: 'leading-[2.125rem]' },
  { size: '3xl', font: 'text-[2.125rem]', line: 'leading-[2.5625rem]' },
  { size: '4xl', font: 'text-[2.5rem]', line: 'leading-[3rem]' },
  { size: '5xl', font: 'text-[3rem]', line: 'leading-[3.5rem]' },
] as const;

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline',
        vue3: 'inline',
        vue2: 'inline',
        'web-components': 'inline',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-text-root',
  setup(def) {
    // Base owns the eight finite presentation inputs, defaults and untouched slot.
    // No selection override: document text is selectable, control text inherits
    // its actual owner's selection policy, including inside portaled controls.
    const text = asTextRoot();
    for (let i = 0; i < SIZES.length; i++) {
      const { size, font, line } = SIZES[i]!;
      def.rule({ when: (read) => read.get(text.size) === size, style: tw(font) });
      // The line height applies only with leading=size: two line heights on one
      // subject have no defined winner on every host.
      def.rule({
        when: (read) => read.get(text.size) === size && read.get(text.leading) === 'size',
        style: tw(line),
      });
    }
    def.rule({ when: (read) => read.get(text.tone) === 'default', style: tw('text-foreground') });
    def.rule({
      when: (read) => read.get(text.tone) === 'muted',
      style: tw('text-muted-foreground'),
    });
    def.rule({ when: (read) => read.get(text.tone) === 'inherit', style: tw('text-inherit') });
    def.rule({ when: (read) => read.get(text.weight) === 'normal', style: tw('font-normal') });
    def.rule({ when: (read) => read.get(text.weight) === 'medium', style: tw('font-medium') });
    def.rule({ when: (read) => read.get(text.weight) === 'semibold', style: tw('font-semibold') });
    def.rule({ when: (read) => read.get(text.weight) === 'bold', style: tw('font-bold') });
    def.rule({ when: (read) => read.get(text.font) === 'body', style: tw('font-sans') });
    def.rule({ when: (read) => read.get(text.font) === 'heading', style: tw('font-heading') });
    def.rule({ when: (read) => read.get(text.font) === 'mono', style: tw('font-mono') });
    def.rule({ when: (read) => read.get(text.leading) === 'tighter', style: tw('leading-[1.1]') });
    def.rule({ when: (read) => read.get(text.leading) === 'tight', style: tw('leading-tight') });
    def.rule({ when: (read) => read.get(text.leading) === 'snug', style: tw('leading-snug') });
    def.rule({ when: (read) => read.get(text.leading) === 'normal', style: tw('leading-normal') });
    def.rule({
      when: (read) => read.get(text.leading) === 'relaxed',
      style: tw('leading-relaxed'),
    });
    def.rule({
      when: (read) => read.get(text.tracking) === 'normal',
      style: tw('tracking-normal'),
    });
    def.rule({ when: (read) => read.get(text.tracking) === 'tight', style: tw('tracking-tight') });
    def.rule({
      when: (read) => read.get(text.tracking) === 'tighter',
      style: tw('tracking-tighter'),
    });
    def.rule({ when: (read) => read.get(text.emphasis) === 'normal', style: tw('not-italic') });
    def.rule({ when: (read) => read.get(text.emphasis) === 'italic', style: tw('italic') });
    def.rule({ when: (read) => read.get(text.decoration) === 'none', style: tw('no-underline') });
    def.rule({
      when: (read) => read.get(text.decoration) === 'underline',
      style: tw('underline'),
    });
    def.rule({
      when: (read) => read.get(text.decoration) === 'line-through',
      style: tw('line-through'),
    });
    return (r) => r.slot();
  },
});
