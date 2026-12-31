import { siteTextRecipe } from '../site-text-recipes';
import {
  UNDERLINE_TABS_PROPS,
  underlineTabsListSurfaceStyle,
  underlineTabTriggerSurfaceStyle,
} from '../underline-tabs-style';
import type { DemoBoxAttrs, DemoNode } from './demo-types';
import type {
  ProjectionComponentId,
  ProjectionFamilyId,
  ProjectionSelectParts,
} from './projection-families';
import type { ProjectionThemeSurfaceStyle } from './projection-theme';
import { createProjectedProto } from './projection-theme-surface';
import type { RuntimeId } from './runtimes/ids';

type DemoBoxNode = Extract<DemoNode, { kind: 'box' }>;

export type ProjectionControlId = 'runtime' | 'family' | 'component';

export const PROJECTION_FOCUS_KEYS = Object.freeze({
  runtime: 'runtime-select',
  family: 'projection-family-select',
  component: 'component-select',
} as const);

export type ProjectionFocusKey = (typeof PROJECTION_FOCUS_KEYS)[ProjectionControlId];

export type ProjectionControlOption<Value extends string = string> = Readonly<{
  value: Value;
  label: string;
  disabled?: boolean;
}>;

export type ProjectionControlConfig<Value extends string> = Readonly<{
  label: string;
  /** Compact command bars retain the Trigger's accessible name without a second visual row. */
  labelPresentation?: 'visible' | 'accessible';
  /** Runtime Box may use a genuine controlled Tabs composition. */
  presentation?: 'select' | 'tabs';
  placeholder?: string;
  /** Consumer opt-in for full selected values under narrow/text-enlarged layout. */
  wrapValue?: boolean;
  /** Consumer-owned minimum target height. */
  minHeight?: string;
  /** Consumer-owned vertical spacing. */
  paddingBlock?: string;
  /** Explicit Brutalist Trigger presentation; other families keep their own recipe. */
  brutalistTriggerAppearance?: 'flat' | 'elevated';
  /** Shadcn presentation; Brutalist retains its separate explicit appearance. */
  triggerAppearance?: 'default' | 'ghost';
  compactTriggerAppearance?: 'default' | 'ghost';
  /** Explicit family projection; never overrides another family's recipe. */
  shadcnStyleProfile?: 'new-york-v4' | 'rhea' | 'luma';
  options: readonly ProjectionControlOption<Value>[];
  onValueChange(value: Value): void;
}>;

export type ProjectionCompositionControls = Readonly<{
  runtime: ProjectionControlConfig<RuntimeId>;
  family: ProjectionControlConfig<ProjectionFamilyId>;
  component: ProjectionControlConfig<ProjectionComponentId>;
}>;

export const REF_PREFIX = '__pui_projection__';
export const SCOPE_REF = `${REF_PREFIX}scope`;
export const CONTENT_REF = `${REF_PREFIX}content`;

export const CONTROL_REFS: Readonly<
  Record<ProjectionControlId, Readonly<{ box: string; root: string; trigger: string }>>
> = Object.freeze({
  runtime: {
    box: `${REF_PREFIX}runtime_box`,
    root: `${REF_PREFIX}runtime_root`,
    trigger: `${REF_PREFIX}runtime_trigger`,
  },
  family: {
    box: `${REF_PREFIX}family_box`,
    root: `${REF_PREFIX}family_root`,
    trigger: `${REF_PREFIX}family_trigger`,
  },
  component: {
    box: `${REF_PREFIX}component_box`,
    root: `${REF_PREFIX}component_root`,
    trigger: `${REF_PREFIX}component_trigger`,
  },
});

export function assertControl<Value extends string>(
  id: ProjectionControlId,
  currentValue: Value,
  config: ProjectionControlConfig<Value>
): void {
  if (!config.label.trim()) {
    throw new Error(`[PrototypePreviewer] projection ${id} control requires a label.`);
  }
  const values = new Set<string>();
  for (const option of config.options) {
    if (!option.value || !option.label.trim()) {
      throw new Error(`[PrototypePreviewer] projection ${id} control has an invalid option.`);
    }
    if (values.has(option.value)) {
      throw new Error(
        `[PrototypePreviewer] projection ${id} control declares duplicate value "${option.value}".`
      );
    }
    values.add(option.value);
  }
  if (!values.has(currentValue)) {
    throw new Error(
      `[PrototypePreviewer] projection ${id} control has no option for current value "${currentValue}".`
    );
  }
}

export function triggerAppearance(
  config: ProjectionControlConfig<string>,
  prototypeId: string,
  compact = false
): string | undefined {
  if (prototypeId === 'brutalist-select-trigger') return config.brutalistTriggerAppearance;
  const appearance =
    compact && config.compactTriggerAppearance
      ? config.compactTriggerAppearance
      : config.triggerAppearance;
  return appearance;
}

export function createSelectControl<Value extends string>(
  id: ProjectionControlId,
  currentValue: Value,
  config: ProjectionControlConfig<Value>,
  selectParts: ProjectionSelectParts,
  coordinateAttrs: DemoBoxAttrs,
  themeSurfaceStyle: ProjectionThemeSurfaceStyle | undefined,
  locked: boolean
): DemoBoxNode {
  const refs = CONTROL_REFS[id];
  const label = {
    kind: 'box',
    className: 'pui-projection-control-label',
    attrs: {
      ...coordinateAttrs,
      'data-projection-control-label': id,
    },
    children: [
      createProjectedProto(
        `${coordinateAttrs['data-projection-family']}-text-root`,
        coordinateAttrs,
        themeSurfaceStyle,
        {
          rootTag: 'span',
          props: {
            ...siteTextRecipe(
              'label',
              coordinateAttrs['data-projection-family'] === 'brutalist' ? 'brutalist' : 'shadcn'
            ),
          },
          children: [config.label],
        }
      ),
    ],
  } satisfies DemoBoxNode;
  const value = createProjectedProto(selectParts.value, coordinateAttrs, undefined, {
    props: { placeholder: config.placeholder ?? config.label },
    // Preview controls retain their default truncation. A consumer such as
    // compact Header settings may explicitly request full-value wrapping.
    surfaceStyle: {
      display: 'block',
      minWidth: '0',
      flex: '1 1 auto',
      overflow: config.wrapValue ? 'visible' : 'hidden',
      textOverflow: config.wrapValue ? 'clip' : 'ellipsis',
      whiteSpace: config.wrapValue ? 'normal' : 'nowrap',
      ...(config.wrapValue ? { overflowWrap: 'anywhere' } : {}),
    },
  });
  const trigger = createProjectedProto(selectParts.trigger, coordinateAttrs, undefined, {
    ref: refs.trigger,
    props: {
      accessibleLabel: config.label,
      ...(triggerAppearance(config, selectParts.trigger)
        ? { appearance: triggerAppearance(config, selectParts.trigger) }
        : {}),
    },
    // The consumer owns available width; Shadcn keeps its Prototype density.
    surfaceStyle: {
      width: '100%',
      minWidth: '0',
      maxWidth: '100%',
      ...(selectParts.surface
        ? {}
        : {
            minHeight: 'var(--site-select-control-height, var(--site-control-height, 2.25rem))',
            paddingBlock: 'var(--site-select-control-padding-block, 0.5rem)',
          }),
      ...(config.wrapValue ? { height: 'auto' } : {}),
      ...(config.minHeight ? { minHeight: config.minHeight } : {}),
      ...(config.paddingBlock ? { paddingBlock: config.paddingBlock } : {}),
    },
    // Public Select owns the stable author name; content is only the current value.
    children: [value],
  });
  const items = config.options.map((option) =>
    createProjectedProto(selectParts.item, coordinateAttrs, undefined, {
      props: {
        value: option.value,
        textValue: option.label,
        disabled: option.disabled === true,
      },
      children: selectParts.itemText
        ? [
            createProjectedProto(selectParts.itemText, coordinateAttrs, undefined, {
              // A control whose Trigger value may reflow must let its popup
              // rows reflow with it. A row that keeps its intrinsic label
              // width is wider than the popup at enlarged text sizes, so the
              // selected row no longer fits its own scrollport and the
              // placement host refuses to present the popup at all.
              ...(config.wrapValue
                ? {
                    surfaceStyle: {
                      minWidth: '0',
                      flex: '1 1 auto',
                      whiteSpace: 'normal',
                      overflowWrap: 'anywhere',
                    },
                  }
                : {}),
              children: [option.label],
            }),
          ]
        : config.wrapValue
          ? [
              {
                kind: 'box',
                tag: 'span',
                attrs: {
                  ...coordinateAttrs,
                  // Families without ItemText still expose the consumer's own
                  // label node; apply the same opt-in without styling Item.
                  style:
                    'min-width: 0; flex: 1 1 auto; white-space: normal; overflow-wrap: anywhere;',
                },
                children: [option.label],
              } satisfies DemoBoxNode,
            ]
          : [option.label],
    })
  );
  const content = createProjectedProto(selectParts.content, coordinateAttrs, undefined, {
    ...(selectParts.surface ? {} : { props: { position: 'popper', align: 'start' } }),
    children:
      selectParts.surface && selectParts.viewport
        ? [
            createProjectedProto(selectParts.surface, coordinateAttrs, undefined, {
              children: [
                createProjectedProto(selectParts.viewport, coordinateAttrs, undefined, {
                  children: selectParts.group
                    ? [
                        createProjectedProto(selectParts.group, coordinateAttrs, undefined, {
                          children: items,
                        }),
                      ]
                    : items,
                }),
              ],
            }),
          ]
        : items,
  });
  const root = createProjectedProto(selectParts.root, coordinateAttrs, themeSurfaceStyle, {
    ref: refs.root,
    props: {
      value: currentValue,
      disabled: locked,
      closeOnSelect: true,
      ...(selectParts.root === 'shadcn-select-root' && config.shadcnStyleProfile
        ? { styleProfile: config.shadcnStyleProfile }
        : {}),
    },
    // Width is a host-owned normalized surface input projected by every
    // Adapter. Website CSS must not reach through the wrapper to style the
    // physical combobox surface.
    surfaceStyle: { width: '100%', minWidth: '0', maxWidth: '100%' },
    children: [trigger, content],
  });

  return {
    kind: 'box',
    ref: refs.box,
    className: 'pui-projection-control',
    attrs: {
      ...coordinateAttrs,
      'data-projection-control': id,
      'data-projection-id': `${id}-control`,
      'aria-disabled': String(locked),
    },
    children: config.labelPresentation === 'accessible' ? [root] : [label, root],
  };
}

export function createRuntimeTabsControl(params: {
  runtimeId: RuntimeId;
  projectionFamilyId: ProjectionFamilyId;
  config: ProjectionControlConfig<RuntimeId>;
  tabsParts: Readonly<Record<'root' | 'list' | 'trigger' | 'content', string>>;
  coordinateAttrs: DemoBoxAttrs;
  themeSurfaceStyle: ProjectionThemeSurfaceStyle | undefined;
  locked: boolean;
}): DemoBoxNode {
  const {
    runtimeId,
    projectionFamilyId,
    config,
    tabsParts,
    coordinateAttrs,
    themeSurfaceStyle,
    locked,
  } = params;
  const runtimeTriggerRef = (value: string) =>
    value === runtimeId ? CONTROL_REFS.runtime.trigger : `${CONTROL_REFS.runtime.trigger}_${value}`;
  return {
    kind: 'box',
    ref: CONTROL_REFS.runtime.box,
    className: 'pui-projection-control pui-runtime-tabs-control',
    attrs: {
      ...coordinateAttrs,
      'data-projection-control': 'runtime',
      'data-runtime-tabs': '',
      'aria-disabled': String(locked),
    },
    children: [
      createProjectedProto(tabsParts.list, coordinateAttrs, themeSurfaceStyle, {
        props: {
          ...UNDERLINE_TABS_PROPS,
          a11yLabel: config.label,
          loop: true,
        },
        surfaceStyle: underlineTabsListSurfaceStyle(),
        children: config.options.map((option) =>
          createProjectedProto(tabsParts.trigger, coordinateAttrs, undefined, {
            ref: runtimeTriggerRef(option.value),
            props: {
              value: option.value,
              appearance: 'underline',
              disabled: option.disabled === true,
            },
            surfaceStyle: underlineTabTriggerSurfaceStyle(),
            children: [option.label],
          })
        ),
      }),
    ],
  };
}

export function eventValue(event: Event): string | undefined {
  const value = (event as CustomEvent<{ value?: unknown }>).detail?.value;
  return typeof value === 'string' ? value : undefined;
}

export function callbackValue(detail: unknown): string | undefined {
  if (!detail || typeof detail !== 'object') return undefined;
  const value = (detail as { value?: unknown }).value;
  return typeof value === 'string' ? value : undefined;
}
