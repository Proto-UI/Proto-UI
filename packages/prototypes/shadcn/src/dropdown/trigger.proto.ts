import {
  definePrototype,
  tw,
  type Renderer,
  type SvgFactories,
  type SvgNode,
} from '@proto.ui/core/authoring';
import { asDropdownTrigger } from '@proto.ui/prototypes-base/dropdown/trigger/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import {
  SHADCN_ACTION_RADIUS,
  SHADCN_ACTION_SIZES,
  SHADCN_ACTION_TEXT,
  SHADCN_ACTION_FOCUS,
  SHADCN_BUTTON_OUTLINE,
  SHADCN_BUTTON_OUTLINE_HOVER,
  SHADCN_MODERN_ACTION_STYLES,
} from '../button/profiles';

const DEFAULT_INDICATOR_ICON = 'chevron-down';
const DEFAULT_INDICATOR_SIZE = 16;
const DEFAULT_INDICATOR_STROKE_WIDTH = 2;

type IndicatorIconShape = 'chevron-down' | 'chevrons-up-down';
type IndicatorIconBuilder = (svg: SvgFactories) => SvgNode | SvgNode[];

const INDICATOR_ICON_SHAPES: Record<IndicatorIconShape, IndicatorIconBuilder> = {
  'chevron-down': (svg) => svg.path({ d: 'm6 9 6 6 6-6' }),
  'chevrons-up-down': (svg) => [svg.path({ d: 'm7 15 5 5 5-5' }), svg.path({ d: 'm7 9 5-5 5 5' })],
};

function toPositiveNumber(value: number, fallback: number): number {
  if (!(value > 0 && value < 1 / 0)) return fallback;
  return value;
}

function renderIndicatorIcon(
  renderer: Renderer,
  options: {
    icon: IndicatorIconShape;
    size: number;
    strokeWidth: number;
  }
) {
  return renderer.svg.root(
    {
      viewBox: '0 0 24 24',
      width: options.size,
      height: options.size,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: options.strokeWidth,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    INDICATOR_ICON_SHAPES[options.icon](renderer.svg)
  );
}

const dropdownTrigger = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-dropdown-trigger',
  setup(def) {
    // P-SHADCN-DROPDOWN-MENU-TRIGGER-INDICATOR-EXTENSION
    const props = def.props.define({
      indicator: { type: 'boolean', empty: 'fallback', default: false },
      indicatorIcon: {
        type: 'enum',
        empty: 'fallback',
        default: DEFAULT_INDICATOR_ICON,
        options: ['chevron-down', 'chevrons-up-down'],
      },
      indicatorSize: { type: 'number', empty: 'fallback', default: DEFAULT_INDICATOR_SIZE },
      indicatorStrokeWidth: {
        type: 'number',
        empty: 'fallback',
        default: DEFAULT_INDICATOR_STROKE_WIDTH,
      },
    });

    // P-SHADCN-DROPDOWN-MENU-TRIGGER-BASE-INHERITANCE,
    // P-SHADCN-DROPDOWN-MENU-TRIGGER-CURRENT-BASE-DEVIATIONS
    const { disabled, hovered, focusVisible, pressed } = asDropdownTrigger();
    const style = setupShadcnStyleSelection04(def, 'nova');
    // Cataloged Proto extension: upstream Trigger is headless. Reuse only
    // finite outline paint, never asButton or another interaction owner.
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex items-center justify-center border outline-none select-none transition-colors'
      ),
    });
    for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
      const id = SHADCN_MODERN_ACTION_STYLES[i]!;
      const body = `${SHADCN_ACTION_SIZES[`${id}-default`]} ${SHADCN_ACTION_TEXT[id]} ${SHADCN_BUTTON_OUTLINE[id]}`;
      def.rule({
        when: (read) => read.get(style) === id,
        style: tw(SHADCN_ACTION_RADIUS[id], body),
      });
      def.rule({
        when: (read) => read.get(style) === id && (read.get(hovered) || read.get(pressed)),
        style: tw(SHADCN_BUTTON_OUTLINE_HOVER[id]),
      });
      def.rule({
        when: (read) => read.get(style) === id && read.get(focusVisible),
        style: tw(SHADCN_ACTION_FOCUS[id]),
      });
    }
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw(
        SHADCN_ACTION_RADIUS['new-york-v4'],
        'h-9 gap-2 px-4 text-sm font-medium border-border bg-background shadow-xs'
      ),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && (read.get(hovered) || read.get(pressed)),
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(focusVisible),
      style: tw(SHADCN_ACTION_FOCUS['new-york-v4']),
    });

    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });

    return (renderer) => {
      const indicatorEnabled = renderer.get(props.indicator) !== false;
      const indicatorIcon: IndicatorIconShape =
        renderer.get(props.indicatorIcon) === 'chevrons-up-down'
          ? 'chevrons-up-down'
          : DEFAULT_INDICATOR_ICON;
      const indicatorSize = toPositiveNumber(
        renderer.get(props.indicatorSize),
        DEFAULT_INDICATOR_SIZE
      );
      const indicatorStrokeWidth = toPositiveNumber(
        renderer.get(props.indicatorStrokeWidth),
        DEFAULT_INDICATOR_STROKE_WIDTH
      );
      return [
        renderer.slot(),
        indicatorEnabled
          ? [
              renderIndicatorIcon(renderer, {
                icon: indicatorIcon,
                size: indicatorSize,
                strokeWidth: indicatorStrokeWidth,
              }),
            ]
          : [],
      ];
    };
  },
});

/** P-SHADCN-DROPDOWN-MENU-TRIGGER-DIRECT-ENTRY; parity is bounded by P-SHADCN-DROPDOWN-MENU-TRIGGER-COMPATIBILITY-SUBSET. */

export default dropdownTrigger;
