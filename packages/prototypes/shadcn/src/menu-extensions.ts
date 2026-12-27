import { definePrototype, tw, type AsHookCaller, type Prototype, type State } from '@proto.ui/core';
import type {
  MenubarCheckboxItemAsHookContract as MenuCheckboxItemAsHookContract,
  MenubarCheckboxItemExposes as MenuCheckboxItemExposes,
  MenubarCheckboxItemProps as MenuCheckboxItemProps,
  MenubarGroupAsHookContract as MenuGroupAsHookContract,
  MenubarGroupExposes as MenuGroupExposes,
  MenubarGroupProps as MenuGroupProps,
  MenubarLabelAsHookContract as MenuLabelAsHookContract,
  MenubarLabelExposes as MenuLabelExposes,
  MenubarLabelProps as MenuLabelProps,
  MenubarRadioGroupAsHookContract as MenuRadioGroupAsHookContract,
  MenubarRadioGroupExposes as MenuRadioGroupExposes,
  MenubarRadioGroupProps as MenuRadioGroupProps,
  MenubarRadioItemAsHookContract as MenuRadioItemAsHookContract,
  MenubarRadioItemExposes as MenuRadioItemExposes,
  MenubarRadioItemProps as MenuRadioItemProps,
  MenubarSeparatorAsHookContract as MenuSeparatorAsHookContract,
  MenubarSeparatorExposes as MenuSeparatorExposes,
  MenubarSeparatorProps as MenuSeparatorProps,
  MenubarSubAsHookContract as MenuSubAsHookContract,
  MenubarSubContentAsHookContract as MenuSubContentAsHookContract,
  MenubarSubContentExposes as MenuSubContentExposes,
  MenubarSubContentProps as MenuSubContentProps,
  MenubarSubExposes as MenuSubExposes,
  MenubarSubProps as MenuSubProps,
  MenubarSubTriggerAsHookContract as MenuSubTriggerAsHookContract,
  MenubarSubTriggerExposes as MenuSubTriggerExposes,
  MenubarSubTriggerProps as MenuSubTriggerProps,
} from '@proto.ui/prototypes-base/menubar';
import { SHADCN_STYLE_IDS, setupShadcnStyleScope, type ShadcnStyleProps } from './style-scope';
import {
  MENU_PROFILES,
  setupMenuItemPaint,
  setupMenuOpenPaint,
  setupMenuStyle,
  setupMenuSurface,
} from './dropdown/visual';

export type ShadcnMenuGroupProps = MenuGroupProps & ShadcnStyleProps;
export type ShadcnMenuLabelProps = MenuLabelProps & ShadcnStyleProps & { inset?: boolean };
export type ShadcnMenuSeparatorProps = MenuSeparatorProps & ShadcnStyleProps;
export type ShadcnMenuCheckboxItemProps = MenuCheckboxItemProps &
  ShadcnStyleProps & { inset?: boolean; variant?: 'default' | 'destructive' };
export type ShadcnMenuRadioGroupProps = MenuRadioGroupProps & ShadcnStyleProps;
export type ShadcnMenuRadioItemProps = MenuRadioItemProps &
  ShadcnStyleProps & { inset?: boolean; variant?: 'default' | 'destructive' };
export type ShadcnMenuSubProps = MenuSubProps & ShadcnStyleProps;
export type ShadcnMenuSubTriggerProps = MenuSubTriggerProps &
  ShadcnStyleProps & { inset?: boolean; variant?: 'default' | 'destructive' };
export type ShadcnMenuSubContentProps = MenuSubContentProps & ShadcnStyleProps;

export type ShadcnMenuExtensionHooks = {
  group?: AsHookCaller<MenuGroupProps, MenuGroupExposes, MenuGroupAsHookContract>;
  label?: AsHookCaller<MenuLabelProps, MenuLabelExposes, MenuLabelAsHookContract>;
  separator?: AsHookCaller<MenuSeparatorProps, MenuSeparatorExposes, MenuSeparatorAsHookContract>;
  checkboxItem: AsHookCaller<
    MenuCheckboxItemProps,
    MenuCheckboxItemExposes,
    MenuCheckboxItemAsHookContract
  >;
  radioGroup: AsHookCaller<
    MenuRadioGroupProps,
    MenuRadioGroupExposes,
    MenuRadioGroupAsHookContract
  >;
  radioItem: AsHookCaller<MenuRadioItemProps, MenuRadioItemExposes, MenuRadioItemAsHookContract>;
  sub: AsHookCaller<MenuSubProps, MenuSubExposes, MenuSubAsHookContract>;
  subTrigger: AsHookCaller<
    MenuSubTriggerProps,
    MenuSubTriggerExposes,
    MenuSubTriggerAsHookContract
  >;
  subContent: AsHookCaller<
    MenuSubContentProps,
    MenuSubContentExposes,
    MenuSubContentAsHookContract
  >;
};

export function createShadcnMenuExtensions(config: {
  slug: string;
  kind: 'dropdown' | 'menubar' | 'context-menu';
  hooks: ShadcnMenuExtensionHooks;
}) {
  const { slug, kind, hooks } = config;

  const group: Prototype<ShadcnMenuGroupProps, MenuGroupExposes> | undefined = hooks.group
    ? definePrototype<ShadcnMenuGroupProps, MenuGroupExposes>({
        rootSurface: {
          'resolution': { 'kind': 'host' },
          'layout': {
            'kind': 'explicit',
            'targets': {
              'react': 'block',
              'vue3': 'block',
              'vue2': 'block',
              'web-components': 'block',
              'gpui': 'box',
              'flutter': 'box',
            },
          },
        },
        name: `shadcn-${slug}-group`,
        modules: hooks.group.modules,
        setup(def) {
          const behavior = hooks.group!();
          setupShadcnStyleScope(def);
          return behavior.render;
        },
      })
    : undefined;

  const label: Prototype<ShadcnMenuLabelProps, MenuLabelExposes> | undefined = hooks.label
    ? definePrototype<ShadcnMenuLabelProps, MenuLabelExposes>({
        rootSurface: {
          'resolution': { 'kind': 'host' },
          'layout': {
            'kind': 'explicit',
            'targets': {
              'react': 'block',
              'vue3': 'block',
              'vue2': 'block',
              'web-components': 'block',
              'gpui': 'box',
              'flutter': 'box',
            },
          },
        },
        name: `shadcn-${slug}-label`,
        modules: hooks.label.modules,
        setup(def) {
          const behavior = hooks.label!();
          def.props.define({ inset: { type: 'boolean', empty: 'fallback' } });
          def.props.setDefaults({ inset: false });
          const style = setupMenuStyle(def);
          for (const id of SHADCN_STYLE_IDS) {
            def.rule({
              when: (w) => w.state(style).eq(id),
              intent: (i) =>
                i.feedback.style.use(
                  tw(MENU_PROFILES[`${id}-label`], MENU_PROFILES[`${id}-right`])
                ),
            });
            def.rule({
              when: (w) => w.all(w.state(style).eq(id), w.prop('inset').eq(false)),
              intent: (i) => i.feedback.style.use(tw(MENU_PROFILES[`${id}-left`])),
            });
            def.rule({
              when: (w) => w.all(w.state(style).eq(id), w.prop('inset').eq(true)),
              intent: (i) => i.feedback.style.use(tw(MENU_PROFILES[`${id}-inset`])),
            });
          }
          return behavior.render;
        },
      })
    : undefined;

  const separator: Prototype<ShadcnMenuSeparatorProps, MenuSeparatorExposes> | undefined =
    hooks.separator
      ? definePrototype<ShadcnMenuSeparatorProps, MenuSeparatorExposes>({
          rootSurface: {
            'resolution': { 'kind': 'host' },
            'layout': {
              'kind': 'explicit',
              'targets': {
                'react': 'block',
                'vue3': 'block',
                'vue2': 'block',
                'web-components': 'block',
                'gpui': 'box',
                'flutter': 'box',
              },
            },
          },
          name: `shadcn-${slug}-separator`,
          modules: hooks.separator.modules,
          setup(def) {
            const behavior = hooks.separator!();
            const style = setupMenuStyle(def);
            def.feedback.style.use(tw('h-px'));
            for (const id of SHADCN_STYLE_IDS) {
              def.rule({
                when: (w) => w.state(style).eq(id),
                intent: (i) => i.feedback.style.use(tw(MENU_PROFILES[`${id}-separator`])),
              });
            }
            return behavior.render;
          },
        })
      : undefined;

  const checkboxItem = definePrototype<ShadcnMenuCheckboxItemProps, MenuCheckboxItemExposes>({
    rootSurface: {
      'resolution': { 'kind': 'host' },
      'layout': {
        'kind': 'explicit',
        'targets': {
          'react': 'flex',
          'vue3': 'flex',
          'vue2': 'flex',
          'web-components': 'flex',
          'gpui': 'row',
          'flutter': 'row',
        },
      },
    },
    name: `shadcn-${slug}-checkbox-item`,
    modules: hooks.checkboxItem.modules,
    setup(def) {
      const behavior = hooks.checkboxItem();
      const checked = behavior.getState!('checked')!;
      const indeterminate = behavior.getState!('indeterminate')!;
      const disabled = behavior.getState!('disabled')!;
      const focused = behavior.getState!('focused')!;
      const focusVisible = behavior.getState!('focusVisible')!;
      setupMenuItemPaint(def, { disabled, focused, focusVisible }, kind);
      def.props.setDefaults({ inset: true });
      def.rule({
        when: (w) => w.any(w.state(checked).eq(true), w.state(indeterminate).eq(true)),
        intent: (i) => i.feedback.style.use(tw('font-medium')),
      });
      return behavior.render;
    },
  });

  const radioGroup = definePrototype<ShadcnMenuRadioGroupProps, MenuRadioGroupExposes>({
    rootSurface: {
      'resolution': { 'kind': 'host' },
      'layout': {
        'kind': 'explicit',
        'targets': {
          'react': 'block',
          'vue3': 'block',
          'vue2': 'block',
          'web-components': 'block',
          'gpui': 'box',
          'flutter': 'box',
        },
      },
    },
    name: `shadcn-${slug}-radio-group`,
    modules: hooks.radioGroup.modules,
    setup(def) {
      const behavior = hooks.radioGroup();
      setupShadcnStyleScope(def);
      return behavior.render;
    },
  });

  const radioItem = definePrototype<ShadcnMenuRadioItemProps, MenuRadioItemExposes>({
    rootSurface: {
      'resolution': { 'kind': 'host' },
      'layout': {
        'kind': 'explicit',
        'targets': {
          'react': 'flex',
          'vue3': 'flex',
          'vue2': 'flex',
          'web-components': 'flex',
          'gpui': 'row',
          'flutter': 'row',
        },
      },
    },
    name: `shadcn-${slug}-radio-item`,
    modules: hooks.radioItem.modules,
    setup(def) {
      const behavior = hooks.radioItem();
      const checked = behavior.getState!('checked')!;
      const disabled = behavior.getState!('disabled')!;
      const focused = behavior.getState!('focused')!;
      const focusVisible = behavior.getState!('focusVisible')!;
      setupMenuItemPaint(def, { disabled, focused, focusVisible }, kind);
      def.props.setDefaults({ inset: true });
      def.rule({
        when: (w) => w.state(checked).eq(true),
        intent: (i) => i.feedback.style.use(tw('font-medium')),
      });
      return behavior.render;
    },
  });

  const sub = definePrototype<ShadcnMenuSubProps, MenuSubExposes>({
    rootSurface: { 'resolution': { 'kind': 'host' }, 'layout': { 'kind': 'neutral' } },
    name: `shadcn-${slug}-sub`,
    modules: hooks.sub.modules,
    setup(def) {
      const behavior = hooks.sub();
      setupShadcnStyleScope(def);
      return behavior.render;
    },
  });

  const subTrigger = definePrototype<ShadcnMenuSubTriggerProps, MenuSubTriggerExposes>({
    rootSurface: {
      'resolution': { 'kind': 'host' },
      'layout': {
        'kind': 'explicit',
        'targets': {
          'react': 'flex',
          'vue3': 'flex',
          'vue2': 'flex',
          'web-components': 'flex',
          'gpui': 'row',
          'flutter': 'row',
        },
      },
    },
    name: `shadcn-${slug}-sub-trigger`,
    modules: hooks.subTrigger.modules,
    setup(def) {
      const behavior = hooks.subTrigger();
      const expanded = behavior.getState!('expanded')!;
      const disabled = behavior.getState!('disabled')!;
      const focused = behavior.getState!('focused')!;
      const focusVisible = behavior.getState!('focusVisible')!;
      setupMenuItemPaint(def, { disabled, focused, focusVisible }, kind);
      def.rule({
        when: (w) =>
          w.all(
            w.prop('variant').eq('default'),
            w.state(expanded).eq(true),
            w.state(disabled).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.prop('variant').eq('destructive'),
            w.state(expanded).eq(true),
            w.state(disabled).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-destructive/10 text-destructive')),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.prop('variant').eq('destructive'),
            w.state(expanded).eq(true),
            w.state(disabled).eq(false),
            w.meta('colorScheme').eq('dark')
          ),
        intent: (i) => i.feedback.style.use(tw('bg-destructive/20')),
      });
      return behavior.render;
    },
  });

  const subContent = definePrototype<ShadcnMenuSubContentProps, MenuSubContentExposes>({
    rootSurface: {
      'resolution': { 'kind': 'host' },
      'layout': {
        'kind': 'explicit',
        'targets': {
          'react': 'block',
          'vue3': 'block',
          'vue2': 'block',
          'web-components': 'block',
          'gpui': 'box',
          'flutter': 'box',
        },
      },
    },
    name: `shadcn-${slug}-sub-content`,
    modules: hooks.subContent.modules,
    setup(def) {
      const behavior = hooks.subContent();
      const open = behavior.getState!('open')! as State<boolean>;
      setupMenuSurface(def, kind);
      setupMenuOpenPaint(def, open, true);
      return behavior.render;
    },
  });

  return {
    group,
    label,
    separator,
    checkboxItem,
    radioGroup,
    radioItem,
    sub,
    subTrigger,
    subContent,
  };
}
