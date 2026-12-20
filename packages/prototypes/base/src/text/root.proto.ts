import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';

export interface TextRootHookResult {}

export const asTextRoot: AsHook<TextRootHookResult> = defineAsHook<TextRootHookResult>({
  name: 'as-text-root',
  setup(def) {
    // P-BASE-TEXT-INPUTS: one reusable vocabulary, independent of document roles and pages.
    def.props.define({
      size: {
        type: 'enum',
        options: ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl'],
        default: 'base',
      },
      tone: { type: 'enum', options: ['default', 'muted', 'inherit'], default: 'default' },
      weight: {
        type: 'enum',
        options: ['normal', 'medium', 'semibold', 'bold'],
        default: 'normal',
      },
      font: { type: 'enum', options: ['body', 'heading', 'mono'], default: 'body' },
      leading: {
        type: 'enum',
        options: ['size', 'tighter', 'tight', 'snug', 'normal', 'relaxed'],
        default: 'normal',
      },
      tracking: { type: 'enum', options: ['normal', 'tight', 'tighter'], default: 'normal' },
      emphasis: { type: 'enum', options: ['normal', 'italic'], default: 'normal' },
      decoration: {
        type: 'enum',
        options: ['none', 'underline', 'line-through'],
        default: 'none',
      },
    });
    return {};
  },
});

const textRoot = definePrototype({
  name: 'base-text-root',
  setup() {
    asTextRoot();
    // P-BASE-TEXT-CONTENT, P-BASE-TEXT-PASSIVE: preserve content; never synthesize host semantics.
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default textRoot;
