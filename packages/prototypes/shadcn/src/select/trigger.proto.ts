import { definePrototype, tw, type Prototype, type Renderer } from '@proto.ui/core/authoring';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select/trigger/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import type { ShadcnSelectTriggerProps, ShadcnSelectTriggerExposes } from './types';
import type { ShadcnStyleId } from '../style-scope/ids';
import {
  type SelectTranslucentStyle,
  SELECT_TRIGGER_FOCUS,
  SELECT_TRIGGER_SIZE,
  SELECT_TRIGGER_SM_RADIUS,
  SELECT_TRIGGER_SURFACE,
  SELECT_TRIGGER_SURFACE_BG,
} from './recipes';

/** New York keeps its size-4 opacity-50 chevron; modern profiles size the icon per recipe. */
function renderChevron(renderer: Renderer, style: ShadcnStyleId) {
  const px = style === 'mira' || style === 'sera' ? 14 : 16;
  return renderer.el(
    'span',
    {
      style:
        style === 'new-york-v4'
          ? tw('pointer-events-none flex shrink-0 items-center text-muted-foreground opacity-50')
          : tw('pointer-events-none flex shrink-0 items-center text-muted-foreground'),
    },
    [
      renderer.svg.root(
        {
          viewBox: '0 0 24 24',
          'aria-hidden': 'true',
          width: px,
          height: px,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        renderer.svg.path({ d: 'm6 9 6 6 6-6' })
      ),
    ]
  );
}

export default definePrototype({
  name: 'shadcn-select-trigger',
  setup(def) {
    const { disabled, hovered, pressed, focusVisible, placeholder } = asSelectTrigger();
    const { size, appearance } = def.props.define({
      size: { type: 'enum', options: ['sm', 'default'], empty: 'fallback', default: 'default' },
      appearance: {
        type: 'enum',
        options: ['default', 'ghost'],
        empty: 'fallback',
        default: 'default',
      },
    });
    const scheme = def.meta.preference('preference.colorScheme');
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const validateAppearance = def.action('validateAppearance', (run) => {
      if (run.get(style) !== 'new-york-v4' && run.get(appearance) === 'ghost')
        throw new Error('[shadcn-select-trigger] This profile does not define ghost appearance');
    });
    def.observe([style, appearance], validateAppearance);
    def.lifecycle.onCreated(validateAppearance);
    const standard = def.derive(
      'standard',
      (read) => read.get(style) === 'new-york-v4' && read.get(appearance) === 'default'
    );
    const ghostActive = def.derive(
      'ghostActive',
      (read) => read.get(appearance) === 'ghost' && (read.get(hovered) || read.get(pressed))
    );
    def.rule({
      when: () => true,
      style: tw(
        'flex w-fit items-center justify-between whitespace-nowrap outline-none select-none'
      ),
    });
    def.rule({
      when: (read) => read.get(standard),
      style: tw(
        'gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs transition-[color,box-shadow]'
      ),
    });
    def.rule({
      when: (read) => read.get(appearance) === 'ghost',
      style: tw(
        'gap-2 rounded-md border border-transparent bg-transparent px-3 py-2 text-sm shadow-none transition-[color,box-shadow]'
      ),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(size) === 'default',
      style: tw('h-9'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(size) === 'sm',
      style: tw('h-8'),
    });
    const paintProfile = (id: SelectTranslucentStyle) => {
      def.rule({ when: (read) => read.get(style) === id, style: tw(SELECT_TRIGGER_SURFACE[id]) });
      const paintSize = (variant: 'default' | 'sm') =>
        def.rule({
          when: (read) => read.get(style) === id && read.get(size) === variant,
          style: tw(SELECT_TRIGGER_SIZE[id][variant]),
        });
      paintSize('default');
      paintSize('sm');
      const radius = SELECT_TRIGGER_SM_RADIUS[id] ?? null;
      if (radius !== null)
        def.rule({
          when: (read) => read.get(style) === id && read.get(size) === 'sm',
          style: tw(radius),
        });
      const { dark, darkHover } = SELECT_TRIGGER_SURFACE_BG[id];
      if (dark !== null)
        def.rule({
          when: (read) => read.get(style) === id && read.get(scheme) === 'dark',
          style: tw(dark),
        });
      if (darkHover !== null)
        def.rule({
          when: (read) =>
            read.get(style) === id && read.get(scheme) === 'dark' && read.get(hovered),
          style: tw(darkHover),
        });
      def.rule({
        when: (read) => read.get(style) === id && read.get(focusVisible),
        style: tw(SELECT_TRIGGER_FOCUS[id]),
      });
    };
    paintProfile('vega');
    paintProfile('nova');
    paintProfile('maia');
    paintProfile('lyra');
    paintProfile('mira');
    paintProfile('luma');
    paintProfile('sera');
    paintProfile('rhea');
    def.rule({
      when: (read) => read.get(placeholder) && !read.get(ghostActive),
      style: tw('text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(standard) && read.get(scheme) === 'dark',
      style: tw('bg-input/30'),
    });
    def.rule({
      when: (read) => read.get(standard) && read.get(scheme) === 'dark' && read.get(hovered),
      style: tw('bg-input/50'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(focusVisible),
      style: tw('border-ring ring-3 ring-ring/50'),
    });
    def.rule({
      when: (read) => read.get(ghostActive),
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('cursor-not-allowed opacity-50') });
    return (r) => r.el('div', {}, [r.slot(), renderChevron(r, r.get(style))]);
  },
}) as Prototype<ShadcnSelectTriggerProps, ShadcnSelectTriggerExposes>;
