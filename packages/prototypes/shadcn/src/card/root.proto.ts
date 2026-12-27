import { definePrototype, tw } from '@proto.ui/core/authoring';
import { type ShadcnStyleId } from '../style-scope/ids';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { CARD_DENSITY_04 } from './authoring';

const CARD_SIZE_OPTIONS = ['default', 'sm'] as const;

export const ShadcnCardRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-card-root',
  setup(def) {
    const scope = setupShadcnStyleScope04(def);
    const props = def.props.define({
      size: {
        type: 'enum',
        options: CARD_SIZE_OPTIONS,
        empty: 'fallback',
        default: 'default',
      },
    });
    def.context.provide(CARD_DENSITY_04, (read) => read.get(props.size));
    const style = def.derive<ShadcnStyleId>('cardResolvedStyle', (read) => {
      const next = read.get(scope);
      return next === 'inherit' ? 'new-york-v4' : next;
    });
    const validate = def.action('validateCardStyle', (run) => {
      const current = run.get(style);
      if (current !== 'new-york-v4' && current !== 'rhea' && current !== 'luma') {
        throw '[shadcn-card] Unsupported style';
      }
      if (current === 'new-york-v4' && run.get(props.size) !== 'default') {
        throw '[shadcn-card] New York supports only default size';
      }
    });
    def.observe([style, props.size], validate);
    def.lifecycle.onCreated(validate);
    const colorScheme = def.meta.preference('preference.colorScheme');

    def.rule({
      when: () => true,
      style: tw('flex flex-col bg-card text-card-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('gap-6 rounded-xl border border-border py-6 shadow-sm'),
    });
    def.rule({
      when: (read) => read.get(style) === 'rhea',
      style: tw(
        'overflow-hidden rounded-[min(var(--pui-radius-4xl),24px)] text-sm shadow-sm ring-1'
      ),
    });
    def.rule({
      when: (read) => read.get(style) === 'luma',
      style: tw('overflow-hidden rounded-[var(--pui-radius-4xl)] text-sm shadow-md ring-1'),
    });
    def.rule({
      when: (read) =>
        (read.get(style) === 'rhea' || read.get(style) === 'luma') &&
        read.get(colorScheme) !== 'dark',
      style: tw('ring-foreground/5'),
    });
    def.rule({
      when: (read) =>
        (read.get(style) === 'rhea' || read.get(style) === 'luma') &&
        read.get(colorScheme) === 'dark',
      style: tw('ring-foreground/10'),
    });
    def.rule({
      when: (read) => read.get(style) === 'rhea' && read.get(props.size) === 'default',
      style: tw('gap-5 py-5'),
    });
    def.rule({
      when: (read) => read.get(style) === 'rhea' && read.get(props.size) === 'sm',
      style: tw('gap-4 py-4'),
    });
    def.rule({
      when: (read) => read.get(style) === 'luma' && read.get(props.size) === 'default',
      style: tw('gap-6 py-6'),
    });
    def.rule({
      when: (read) => read.get(style) === 'luma' && read.get(props.size) === 'sm',
      style: tw('gap-4 py-4'),
    });
    return (r) => r.slot();
  },
});

export default ShadcnCardRoot;
