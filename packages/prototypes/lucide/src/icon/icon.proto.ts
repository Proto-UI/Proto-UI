import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type Definition,
  type Prototype,
} from '@proto.ui/core/authoring';
import { LUCIDE_ICON_NAMES, LUCIDE_ICON_REGISTRY, type LucideIconName } from './icons';
import { renderResolvedLucideShape } from './render';

const DEFAULT_ICON_NAME: LucideIconName = 'circle';
const DEFAULT_ICON_SIZE = 24;
const DEFAULT_STROKE_WIDTH = 2;
const DEFAULT_STROKE = 'currentColor';
const DEFAULT_FILL = 'none';

export interface LucideIconAsHook extends AsHook<void> {}

function setupLucideIcon(def: Definition) {
  // P-LUCIDE-ICON-NAME-BASED-PROPS
  return def.props.define({
    name: { type: 'enum', options: LUCIDE_ICON_NAMES, default: DEFAULT_ICON_NAME },
    size: { type: 'number', default: DEFAULT_ICON_SIZE },
    strokeWidth: { type: 'number', default: DEFAULT_STROKE_WIDTH },
    stroke: { type: 'string', default: DEFAULT_STROKE },
    fill: { type: 'string', default: DEFAULT_FILL },
  });
}

export const asLucideIcon: LucideIconAsHook = defineAsHook({
  name: 'as-lucide-icon',
  setup(def) {
    setupLucideIcon(def);
  },
});

const lucideIcon: Prototype = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'lucide-icon',
  setup(def) {
    // P-LUCIDE-ICON-AUTHORING-ENTRIES
    const props = setupLucideIcon(def);
    return (renderer) =>
      renderResolvedLucideShape(renderer, LUCIDE_ICON_REGISTRY[renderer.get(props.name)], {
        size: renderer.get(props.size),
        strokeWidth: renderer.get(props.strokeWidth),
        stroke: renderer.get(props.stroke),
        fill: renderer.get(props.fill),
      });
  },
});

export default lucideIcon;
