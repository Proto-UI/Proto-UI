import {
  definePrototype,
  tw,
  type Renderer,
  type SvgFactories,
  type SvgNode,
} from '@proto.ui/core/authoring';
import { asDropdownTrigger } from '@proto.ui/prototypes-base/dropdown/trigger/proto';
import {
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
  BRUTALIST_ACTION_MOTION_TOKENS,
} from '../style';

const TRIGGER_BASE_TOKENS =
  'inline-flex shrink-0 items-center justify-center h-10 gap-2 rounded-base border-2 border-black bg-main px-4 font-sans font-medium text-sm whitespace-nowrap text-main-foreground shadow-[4px_4px_0_0_#000] outline-none select-none';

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
  name: 'brutalist-dropdown-trigger',
  setup(def) {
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

    // P-BRUTALIST-DROPDOWN-MENU-TRIGGER-BASE-INHERITANCE
    const { disabled, hovered, focusVisible, pressed } = asDropdownTrigger();
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // P-BRUTALIST-DROPDOWN-MENU-TRIGGER-PAIR-INVARIANT,
    // P-BRUTALIST-DROPDOWN-MENU-TRIGGER-VISUAL-GRAMMAR
    def.rule({
      when: () => true,
      style: tw(TRIGGER_BASE_TOKENS),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) !== 'no-preference',
      style: tw('transition-none'),
    });
    // P-BRUTALIST-DROPDOWN-MENU-TRIGGER-INTERACTION
    def.rule({
      when: (read) => read.get(hovered),
      style: tw(`${BRUTALIST_HOVER_LIFT_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`),
    });
    def.rule({
      when: (read) => read.get(pressed),
      style: tw(`${BRUTALIST_PRESS_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring ring-offset-2 ring-offset-background'),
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
        ...(indicatorEnabled
          ? [
              renderIndicatorIcon(renderer, {
                icon: indicatorIcon,
                size: indicatorSize,
                strokeWidth: indicatorStrokeWidth,
              }),
            ]
          : []),
      ];
    };
  },
});

/** P-BRUTALIST-DROPDOWN-MENU-TRIGGER-ENTRY */

export default dropdownTrigger;
