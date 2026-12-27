import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type PropHandle,
} from '@proto.ui/core/authoring';

export interface TextRootHookResult {
  readonly size: PropHandle<'xs' | 'sm' | 'base' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '5xl'>;
  readonly tone: PropHandle<'default' | 'muted' | 'inherit'>;
  readonly weight: PropHandle<'normal' | 'medium' | 'semibold' | 'bold'>;
  readonly font: PropHandle<'body' | 'heading' | 'mono'>;
  readonly leading: PropHandle<'size' | 'tighter' | 'tight' | 'snug' | 'normal' | 'relaxed'>;
  readonly tracking: PropHandle<'normal' | 'tight' | 'tighter'>;
  readonly emphasis: PropHandle<'normal' | 'italic'>;
  readonly decoration: PropHandle<'none' | 'underline' | 'line-through'>;
}

export const asTextRoot: AsHook<TextRootHookResult> = defineAsHook<TextRootHookResult>({
  name: 'as-text-root',
  setup(def) {
    // P-BASE-TEXT-INPUTS: one reusable vocabulary, independent of document roles and pages.
    const props = def.props.define({
      size: {
        type: 'enum',
        empty: 'fallback',
        options: ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl'],
        default: 'base',
      },
      tone: {
        type: 'enum',
        empty: 'fallback',
        options: ['default', 'muted', 'inherit'],
        default: 'default',
      },
      weight: {
        type: 'enum',
        empty: 'fallback',
        options: ['normal', 'medium', 'semibold', 'bold'],
        default: 'normal',
      },
      font: {
        type: 'enum',
        empty: 'fallback',
        options: ['body', 'heading', 'mono'],
        default: 'body',
      },
      leading: {
        type: 'enum',
        empty: 'fallback',
        options: ['size', 'tighter', 'tight', 'snug', 'normal', 'relaxed'],
        default: 'normal',
      },
      tracking: {
        type: 'enum',
        empty: 'fallback',
        options: ['normal', 'tight', 'tighter'],
        default: 'normal',
      },
      emphasis: {
        type: 'enum',
        empty: 'fallback',
        options: ['normal', 'italic'],
        default: 'normal',
      },
      decoration: {
        type: 'enum',
        empty: 'fallback',
        options: ['none', 'underline', 'line-through'],
        default: 'none',
      },
    });
    return props;
  },
});

export const textRoot = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-text-root',
  setup() {
    asTextRoot();
    // P-BASE-TEXT-CONTENT, P-BASE-TEXT-PASSIVE: preserve content; never synthesize host semantics.
    return (r) => r.slot();
  },
});

export default textRoot;
