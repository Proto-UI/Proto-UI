import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTextRoot } from '@proto.ui/prototypes-base/text/proto';

// P-BRUTALIST-TEXT-PROJECTION: family theme variables own font and ink; all inputs are portable.
const textRoot = definePrototype({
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
  name: 'brutalist-text-root',
  setup(def) {
    const text = asTextRoot();
    def.rule({ when: (read) => read.get(text.size) === 'xs', style: tw('text-xs') });
    def.rule({ when: (read) => read.get(text.size) === 'sm', style: tw('text-sm') });
    def.rule({ when: (read) => read.get(text.size) === 'base', style: tw('text-base') });
    def.rule({ when: (read) => read.get(text.size) === 'lg', style: tw('text-lg') });
    def.rule({ when: (read) => read.get(text.size) === 'xl', style: tw('text-xl') });
    def.rule({ when: (read) => read.get(text.size) === '2xl', style: tw('text-2xl') });
    def.rule({ when: (read) => read.get(text.size) === '3xl', style: tw('text-3xl') });
    def.rule({ when: (read) => read.get(text.size) === '4xl', style: tw('text-4xl') });
    def.rule({ when: (read) => read.get(text.size) === '5xl', style: tw('text-5xl') });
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
    // leading=size keeps the selected size token's line box without an override.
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
    def.rule({
      when: (read) => read.get(text.tracking) === 'tighter',
      style: tw('tracking-tighter'),
    });
    def.rule({ when: (read) => read.get(text.tracking) === 'tight', style: tw('tracking-tight') });
    def.rule({ when: (read) => read.get(text.emphasis) === 'normal', style: tw('not-italic') });
    def.rule({ when: (read) => read.get(text.emphasis) === 'italic', style: tw('italic') });
    def.rule({
      when: (read) => read.get(text.decoration) === 'none',
      style: tw('no-underline'),
    });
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

export default textRoot;
