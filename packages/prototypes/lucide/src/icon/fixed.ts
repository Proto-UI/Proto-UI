import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type Definition,
  type Prototype,
} from '@proto.ui/core/authoring';
import type { LucideShapeFactory, LucideVisualProps } from './contracts';
import { renderResolvedLucideShape } from './render';

export interface LucideFixedIconProps extends LucideVisualProps {}
export type LucideFixedIconExposes = {};
export type LucideFixedIconAsHookContract = {};
export interface LucideFixedIconAsHook extends AsHook<void> {}
export interface LucideFixedIconBundle {
  readonly asHook: LucideFixedIconAsHook;
  readonly prototype: Prototype;
}

const DEFAULT_ICON_SIZE = 24;
const DEFAULT_STROKE_WIDTH = 2;
const DEFAULT_STROKE = 'currentColor';
const DEFAULT_FILL = 'none';

function setupFixedIcon(def: Definition) {
  // P-LUCIDE-ICON-FIXED-PROPS
  return def.props.define({
    size: { type: 'number', default: DEFAULT_ICON_SIZE },
    strokeWidth: { type: 'number', default: DEFAULT_STROKE_WIDTH },
    stroke: { type: 'string', default: DEFAULT_STROKE },
    fill: { type: 'string', default: DEFAULT_FILL },
  });
}

export function createLucideFixedIcon(options: {
  asHookName: string;
  prototypeName: string;
  shapeFactory: LucideShapeFactory;
}): LucideFixedIconBundle {
  // P-LUCIDE-ICON-SINGLE-PROTOCOL, P-LUCIDE-ICON-AUTHORING-ENTRIES
  const asHook: LucideFixedIconAsHook = defineAsHook({
    name: options.asHookName,
    setup(def) {
      setupFixedIcon(def);
    },
  });

  const prototype: Prototype = definePrototype({
    rootSurface: {
      'resolution': { 'kind': 'host' },
      'layout': {
        'kind': 'explicit',
        'targets': {
          'react': 'inline-block',
          'vue3': 'inline-block',
          'vue2': 'inline-block',
          'web-components': 'inline-block',
          'gpui': 'row',
          'flutter': 'row',
        },
      },
    },
    name: options.prototypeName,
    setup(def) {
      const props = setupFixedIcon(def);
      return (renderer) =>
        renderResolvedLucideShape(renderer, options.shapeFactory, {
          size: renderer.get(props.size),
          strokeWidth: renderer.get(props.strokeWidth),
          stroke: renderer.get(props.stroke),
          fill: renderer.get(props.fill),
        });
    },
  });

  return { asHook, prototype };
}
