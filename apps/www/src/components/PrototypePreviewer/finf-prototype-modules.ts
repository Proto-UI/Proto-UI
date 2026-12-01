import type { Prototype } from '@proto.ui/core';
import { registerPrototype } from './registry';

// Explicit source slices. This registry does not confer catalog or release admission.
// Runtime-selected preview loaders keep unselected source families out of eager initialization.
export const finfPrototypeModules: Record<string, () => Promise<void>> = {
  'brutalist-slider-values-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-values-root', module.sliderValuesRoot);
  },
  'brutalist-slider-values-track': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-values-track', module.sliderValuesTrack);
  },
  'brutalist-slider-values-thumb': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-values-thumb', module.sliderValuesThumb);
  },
  'brutalist-slider-values-indicator': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-values-indicator', module.sliderValuesIndicator);
  },
  'brutalist-slider-values-label': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-values-label', module.sliderValuesLabel);
  },
  'brutalist-slider-values-value': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-values-value', module.sliderValuesValue);
  },
  'shadcn-async-region-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/async-region');
    registerExactPrototype('shadcn-async-region-root', module.asyncRegionRoot);
  },
  'shadcn-live-region-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/live-region');
    registerExactPrototype('shadcn-live-region-root', module.liveRegionRoot);
  },
  'brutalist-live-region-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/live-region');
    registerExactPrototype('brutalist-live-region-root', module.liveRegionRoot);
  },
  'brutalist-async-region-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/async-region');
    registerExactPrototype('brutalist-async-region-root', module.asyncRegionRoot);
  },
  'shadcn-image-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/image');
    registerExactPrototype('shadcn-image-root', module.imageRoot);
  },
  'shadcn-table-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/table');
    registerExactPrototype('shadcn-table-root', module.tableRoot);
  },
  'shadcn-table-caption': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/table');
    registerExactPrototype('shadcn-table-caption', module.tableCaption);
  },
  'shadcn-table-row': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/table');
    registerExactPrototype('shadcn-table-row', module.tableRow);
  },
  'shadcn-table-header-cell': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/table');
    registerExactPrototype('shadcn-table-header-cell', module.tableHeaderCell);
  },
  'shadcn-table-cell': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/table');
    registerExactPrototype('shadcn-table-cell', module.tableCell);
  },
  'brutalist-table-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/table');
    registerExactPrototype('brutalist-table-root', module.brutalistTableRoot);
  },
  'brutalist-table-caption': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/table');
    registerExactPrototype('brutalist-table-caption', module.brutalistTableCaption);
  },
  'brutalist-table-row': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/table');
    registerExactPrototype('brutalist-table-row', module.brutalistTableRow);
  },
  'brutalist-table-header-cell': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/table');
    registerExactPrototype('brutalist-table-header-cell', module.brutalistTableHeaderCell);
  },
  'brutalist-table-cell': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/table');
    registerExactPrototype('brutalist-table-cell', module.brutalistTableCell);
  },
  'shadcn-transition': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/transition');
    registerExactPrototype('shadcn-transition', module.transition);
  },
  'shadcn-slider-values-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-values-root', module.sliderValuesRoot);
  },
  'shadcn-slider-values-track': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-values-track', module.sliderValuesTrack);
  },
  'shadcn-slider-values-thumb': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-values-thumb', module.sliderValuesThumb);
  },
  'shadcn-slider-values-indicator': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-values-indicator', module.sliderValuesIndicator);
  },
  'shadcn-slider-values-label': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-values-label', module.sliderValuesLabel);
  },
  'shadcn-slider-values-value': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-values-value', module.sliderValuesValue);
  },
  'shadcn-input-shell-control': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/input-shell');
    registerExactPrototype('shadcn-input-shell-control', module.inputShellControl);
  },
  'duostrap-async-region-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/async-region');
    registerExactPrototype('duostrap-async-region-root', module.asyncRegionRoot);
  },
  'duostrap-live-region-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/live-region');
    registerExactPrototype('duostrap-live-region-root', module.liveRegionRoot);
  },
  'duostrap-image-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/image');
    registerExactPrototype('duostrap-image-root', module.imageRoot);
  },
  'duostrap-table-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/table');
    registerExactPrototype('duostrap-table-root', module.tableRoot);
  },
  'duostrap-table-caption': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/table');
    registerExactPrototype('duostrap-table-caption', module.tableCaption);
  },
  'duostrap-table-row': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/table');
    registerExactPrototype('duostrap-table-row', module.tableRow);
  },
  'duostrap-table-header-cell': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/table');
    registerExactPrototype('duostrap-table-header-cell', module.tableHeaderCell);
  },
  'duostrap-table-cell': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/table');
    registerExactPrototype('duostrap-table-cell', module.tableCell);
  },
  'duostrap-transition': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/transition');
    registerExactPrototype('duostrap-transition', module.transition);
  },
  'duostrap-slider-values-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-values-root', module.sliderValuesRoot);
  },
  'duostrap-slider-values-track': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-values-track', module.sliderValuesTrack);
  },
  'duostrap-slider-values-thumb': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-values-thumb', module.sliderValuesThumb);
  },
  'duostrap-slider-values-indicator': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-values-indicator', module.sliderValuesIndicator);
  },
  'duostrap-slider-values-label': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-values-label', module.sliderValuesLabel);
  },
  'duostrap-slider-values-value': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-values-value', module.sliderValuesValue);
  },
  'duostrap-dialog-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dialog');
    registerExactPrototype('duostrap-dialog-root', module.dialogRoot);
  },
  'duostrap-dialog-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dialog');
    registerExactPrototype('duostrap-dialog-trigger', module.dialogTrigger);
  },
  'duostrap-dialog-mask': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dialog');
    registerExactPrototype('duostrap-dialog-mask', module.dialogMask);
  },
  'duostrap-dialog-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dialog');
    registerExactPrototype('duostrap-dialog-content', module.dialogContent);
  },
  'duostrap-dialog-title': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dialog');
    registerExactPrototype('duostrap-dialog-title', module.dialogTitle);
  },
  'duostrap-dialog-description': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dialog');
    registerExactPrototype('duostrap-dialog-description', module.dialogDescription);
  },
  'duostrap-dialog-close': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dialog');
    registerExactPrototype('duostrap-dialog-close', module.dialogClose);
  },
  'duostrap-dialog-close-icon': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dialog');
    registerExactPrototype('duostrap-dialog-close-icon', module.dialogCloseIcon);
  },
  'duostrap-dialog-header': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dialog');
    registerExactPrototype('duostrap-dialog-header', module.dialogHeader);
  },
  'duostrap-dialog-footer': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dialog');
    registerExactPrototype('duostrap-dialog-footer', module.dialogFooter);
  },
  'duostrap-hover-card-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/hover-card');
    registerExactPrototype('duostrap-hover-card-root', module.hoverCardRoot);
  },
  'duostrap-hover-card-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/hover-card');
    registerExactPrototype('duostrap-hover-card-trigger', module.hoverCardTrigger);
  },
  'duostrap-hover-card-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/hover-card');
    registerExactPrototype('duostrap-hover-card-content', module.hoverCardContent);
  },
  'duostrap-tooltip-group': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/tooltip');
    registerExactPrototype('duostrap-tooltip-group', module.tooltipGroup);
  },
  'duostrap-tooltip-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/tooltip');
    registerExactPrototype('duostrap-tooltip-root', module.tooltipRoot);
  },
  'duostrap-tooltip-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/tooltip');
    registerExactPrototype('duostrap-tooltip-trigger', module.tooltipTrigger);
  },
  'duostrap-tooltip-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/tooltip');
    registerExactPrototype('duostrap-tooltip-content', module.tooltipContent);
  },
  'duostrap-radio-group-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/radio-group');
    registerExactPrototype('duostrap-radio-group-root', module.radioGroupRoot);
  },
  'duostrap-radio-group-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/radio-group');
    registerExactPrototype('duostrap-radio-group-item', module.radioGroupItem);
  },
  'duostrap-radio-group-indicator': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/radio-group');
    registerExactPrototype('duostrap-radio-group-indicator', module.radioGroupIndicator);
  },
  'duostrap-scroll-area-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/scroll-area');
    registerExactPrototype('duostrap-scroll-area-root', module.scrollAreaRoot);
  },
  'duostrap-scroll-area-viewport': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/scroll-area');
    registerExactPrototype('duostrap-scroll-area-viewport', module.scrollAreaViewport);
  },
  'duostrap-scroll-area-scrollbar': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/scroll-area');
    registerExactPrototype('duostrap-scroll-area-scrollbar', module.scrollAreaScrollbar);
  },
  'duostrap-scroll-area-thumb': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/scroll-area');
    registerExactPrototype('duostrap-scroll-area-thumb', module.scrollAreaThumb);
  },
  'liquid-glass-async-region-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/async-region');
    registerExactPrototype('liquid-glass-async-region-root', module.asyncRegionRoot);
  },
  'liquid-glass-live-region-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/live-region');
    registerExactPrototype('liquid-glass-live-region-root', module.liveRegionRoot);
  },
  'liquid-glass-image-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/image');
    registerExactPrototype('liquid-glass-image-root', module.imageRoot);
  },
  'brutalist-image-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/image');
    registerExactPrototype('brutalist-image-root', module.brutalistImageRoot);
  },
  'liquid-glass-table-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/table');
    registerExactPrototype('liquid-glass-table-root', module.tableRoot);
  },
  'liquid-glass-table-caption': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/table');
    registerExactPrototype('liquid-glass-table-caption', module.tableCaption);
  },
  'liquid-glass-table-row': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/table');
    registerExactPrototype('liquid-glass-table-row', module.tableRow);
  },
  'liquid-glass-table-header-cell': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/table');
    registerExactPrototype('liquid-glass-table-header-cell', module.tableHeaderCell);
  },
  'liquid-glass-table-cell': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/table');
    registerExactPrototype('liquid-glass-table-cell', module.tableCell);
  },
  'liquid-glass-transition': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/transition');
    registerExactPrototype('liquid-glass-transition', module.transition);
  },
  'liquid-glass-slider-values-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-values-root', module.sliderValuesRoot);
  },
  'liquid-glass-slider-values-track': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-values-track', module.sliderValuesTrack);
  },
  'liquid-glass-slider-values-thumb': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-values-thumb', module.sliderValuesThumb);
  },
  'liquid-glass-slider-values-indicator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-values-indicator', module.sliderValuesIndicator);
  },
  'liquid-glass-slider-values-label': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-values-label', module.sliderValuesLabel);
  },
  'liquid-glass-slider-values-value': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-values-value', module.sliderValuesValue);
  },
  'liquid-glass-dialog-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dialog');
    registerExactPrototype('liquid-glass-dialog-root', module.dialogRoot);
  },
  'liquid-glass-dialog-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dialog');
    registerExactPrototype('liquid-glass-dialog-trigger', module.dialogTrigger);
  },
  'liquid-glass-dialog-mask': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dialog');
    registerExactPrototype('liquid-glass-dialog-mask', module.dialogMask);
  },
  'liquid-glass-dialog-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dialog');
    registerExactPrototype('liquid-glass-dialog-content', module.dialogContent);
  },
  'liquid-glass-dialog-title': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dialog');
    registerExactPrototype('liquid-glass-dialog-title', module.dialogTitle);
  },
  'liquid-glass-dialog-description': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dialog');
    registerExactPrototype('liquid-glass-dialog-description', module.dialogDescription);
  },
  'liquid-glass-dialog-close': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dialog');
    registerExactPrototype('liquid-glass-dialog-close', module.dialogClose);
  },
  'liquid-glass-hover-card-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/hover-card');
    registerExactPrototype('liquid-glass-hover-card-root', module.hoverCardRoot);
  },
  'liquid-glass-hover-card-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/hover-card');
    registerExactPrototype('liquid-glass-hover-card-trigger', module.hoverCardTrigger);
  },
  'liquid-glass-hover-card-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/hover-card');
    registerExactPrototype('liquid-glass-hover-card-content', module.hoverCardContent);
  },
  'liquid-glass-tooltip-group': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/tooltip');
    registerExactPrototype('liquid-glass-tooltip-group', module.tooltipGroup);
  },
  'liquid-glass-tooltip-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/tooltip');
    registerExactPrototype('liquid-glass-tooltip-root', module.tooltipRoot);
  },
  'liquid-glass-tooltip-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/tooltip');
    registerExactPrototype('liquid-glass-tooltip-trigger', module.tooltipTrigger);
  },
  'liquid-glass-tooltip-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/tooltip');
    registerExactPrototype('liquid-glass-tooltip-content', module.tooltipContent);
  },
  'liquid-glass-radio-group-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/radio-group');
    registerExactPrototype('liquid-glass-radio-group-root', module.radioGroupRoot);
  },
  'liquid-glass-radio-group-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/radio-group');
    registerExactPrototype('liquid-glass-radio-group-item', module.radioGroupItem);
  },
  'liquid-glass-radio-group-indicator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/radio-group');
    registerExactPrototype('liquid-glass-radio-group-indicator', module.radioGroupIndicator);
  },
  'liquid-glass-scroll-area-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/scroll-area');
    registerExactPrototype('liquid-glass-scroll-area-root', module.scrollAreaRoot);
  },
  'liquid-glass-scroll-area-viewport': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/scroll-area');
    registerExactPrototype('liquid-glass-scroll-area-viewport', module.scrollAreaViewport);
  },
  'liquid-glass-scroll-area-scrollbar': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/scroll-area');
    registerExactPrototype('liquid-glass-scroll-area-scrollbar', module.scrollAreaScrollbar);
  },
  'liquid-glass-scroll-area-thumb': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/scroll-area');
    registerExactPrototype('liquid-glass-scroll-area-thumb', module.scrollAreaThumb);
  },
  'liquid-glass-checkbox-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/checkbox');
    registerExactPrototype('liquid-glass-checkbox-root', module.checkboxRoot);
  },
  'liquid-glass-checkbox-indicator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/checkbox');
    registerExactPrototype('liquid-glass-checkbox-indicator', module.checkboxIndicator);
  },
  'liquid-glass-switch-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/switch');
    registerExactPrototype('liquid-glass-switch-root', module.switchRoot);
  },
  'liquid-glass-switch-thumb': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/switch');
    registerExactPrototype('liquid-glass-switch-thumb', module.switchThumb);
  },
  'liquid-glass-input-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/input');
    registerExactPrototype('liquid-glass-input-root', module.inputRoot);
  },
  'liquid-glass-textarea-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/textarea');
    registerExactPrototype('liquid-glass-textarea-root', module.textareaRoot);
  },
  'liquid-glass-separator-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/separator');
    registerExactPrototype('liquid-glass-separator-root', module.separatorRoot);
  },
  'shadcn-field-textarea': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/field');
    registerExactPrototype('shadcn-field-textarea', module.fieldTextarea);
  },
  'base-field-switch': async () => {
    const module = await import('@proto.ui/prototypes-base/field');
    registerExactPrototype('base-field-switch', module.fieldSwitch);
  },
  'base-field-checkbox': async () => {
    const module = await import('@proto.ui/prototypes-base/field');
    registerExactPrototype('base-field-checkbox', module.fieldCheckbox);
  },
  'base-field-radio-group': async () => {
    const module = await import('@proto.ui/prototypes-base/field');
    registerExactPrototype('base-field-radio-group', module.fieldRadioGroup);
  },
  'shadcn-field-checkbox': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/field');
    registerExactPrototype('shadcn-field-checkbox', module.fieldCheckbox);
  },
  'shadcn-field-radio-group': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/field');
    registerExactPrototype('shadcn-field-radio-group', module.fieldRadioGroup);
  },
  'brutalist-field-checkbox': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/field');
    registerExactPrototype('brutalist-field-checkbox', module.fieldCheckbox);
  },
  'brutalist-field-radio-group': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/field');
    registerExactPrototype('brutalist-field-radio-group', module.fieldRadioGroup);
  },
  'brutalist-field-switch': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/field');
    registerExactPrototype('brutalist-field-switch', module.fieldSwitch);
  },
  'base-field-textarea': async () => {
    const module = await import('@proto.ui/prototypes-base/field');
    registerExactPrototype('base-field-textarea', module.fieldTextarea);
  },
  'brutalist-field-textarea': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/field');
    registerExactPrototype('brutalist-field-textarea', module.fieldTextarea);
  },
  'shadcn-field-select-trigger': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/field');
    registerExactPrototype('shadcn-field-select-trigger', module.fieldSelectTrigger);
  },
  'shadcn-field-switch': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/field');
    registerExactPrototype('shadcn-field-switch', module.fieldSwitch);
  },
  'shadcn-tabs-indicator': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/tabs');
    registerExactPrototype('shadcn-tabs-indicator', module.shadcnTabsIndicator);
  },
  'duostrap-field-textarea': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/field');
    registerExactPrototype('duostrap-field-textarea', module.fieldTextarea);
  },
  'duostrap-field-select-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/field');
    registerExactPrototype('duostrap-field-select-trigger', module.fieldSelectTrigger);
  },
  'duostrap-field-switch': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/field');
    registerExactPrototype('duostrap-field-switch', module.fieldSwitch);
  },
  'duostrap-tabs-indicator': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/tabs');
    registerExactPrototype('duostrap-tabs-indicator', module.tabsIndicator);
  },
  'duostrap-select-surface': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/select');
    registerExactPrototype('duostrap-select-surface', module.selectSurface);
  },
  'duostrap-select-viewport': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/select');
    registerExactPrototype('duostrap-select-viewport', module.selectViewport);
  },
  'duostrap-select-item-text': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/select');
    registerExactPrototype('duostrap-select-item-text', module.selectItemText);
  },
  'duostrap-select-group': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/select');
    registerExactPrototype('duostrap-select-group', module.selectGroup);
  },
  'duostrap-select-label': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/select');
    registerExactPrototype('duostrap-select-label', module.selectLabel);
  },
  'duostrap-select-separator': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/select');
    registerExactPrototype('duostrap-select-separator', module.selectSeparator);
  },
  'duostrap-drawer-header': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/drawer');
    registerExactPrototype('duostrap-drawer-header', module.drawerHeader);
  },
  'duostrap-drawer-footer': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/drawer');
    registerExactPrototype('duostrap-drawer-footer', module.drawerFooter);
  },
  'liquid-glass-field-textarea': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/field');
    registerExactPrototype('liquid-glass-field-textarea', module.fieldTextarea);
  },
  'liquid-glass-field-select-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/field');
    registerExactPrototype('liquid-glass-field-select-trigger', module.fieldSelectTrigger);
  },
  'liquid-glass-field-switch': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/field');
    registerExactPrototype('liquid-glass-field-switch', module.fieldSwitch);
  },
  'liquid-glass-tabs-indicator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/tabs');
    registerExactPrototype('liquid-glass-tabs-indicator', module.tabsIndicator);
  },
  'liquid-glass-select-surface': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/select');
    registerExactPrototype('liquid-glass-select-surface', module.selectSurface);
  },
  'liquid-glass-select-viewport': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/select');
    registerExactPrototype('liquid-glass-select-viewport', module.selectViewport);
  },
  'liquid-glass-select-item-text': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/select');
    registerExactPrototype('liquid-glass-select-item-text', module.selectItemText);
  },
  'liquid-glass-select-group': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/select');
    registerExactPrototype('liquid-glass-select-group', module.selectGroup);
  },
  'liquid-glass-select-label': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/select');
    registerExactPrototype('liquid-glass-select-label', module.selectLabel);
  },
  'liquid-glass-select-separator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/select');
    registerExactPrototype('liquid-glass-select-separator', module.selectSeparator);
  },
  'liquid-glass-drawer-header': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/drawer');
    registerExactPrototype('liquid-glass-drawer-header', module.drawerHeader);
  },
  'liquid-glass-drawer-footer': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/drawer');
    registerExactPrototype('liquid-glass-drawer-footer', module.drawerFooter);
  },
  'shadcn-select-group': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/select');
    registerExactPrototype('shadcn-select-group', module.selectGroup);
  },
  'base-alert-dialog-root': async () => {
    const module = await import('@proto.ui/prototypes-base/alert-dialog');
    registerExactPrototype('base-alert-dialog-root', module.alertDialogRoot);
  },
  'base-alert-dialog-trigger': async () => {
    const module = await import('@proto.ui/prototypes-base/alert-dialog');
    registerExactPrototype('base-alert-dialog-trigger', module.alertDialogTrigger);
  },
  'base-alert-dialog-content': async () => {
    const module = await import('@proto.ui/prototypes-base/alert-dialog');
    registerExactPrototype('base-alert-dialog-content', module.alertDialogContent);
  },
  'base-alert-dialog-title': async () => {
    const module = await import('@proto.ui/prototypes-base/alert-dialog');
    registerExactPrototype('base-alert-dialog-title', module.alertDialogTitle);
  },
  'base-alert-dialog-description': async () => {
    const module = await import('@proto.ui/prototypes-base/alert-dialog');
    registerExactPrototype('base-alert-dialog-description', module.alertDialogDescription);
  },
  'base-alert-dialog-cancel': async () => {
    const module = await import('@proto.ui/prototypes-base/alert-dialog');
    registerExactPrototype('base-alert-dialog-cancel', module.alertDialogCancel);
  },
  'base-alert-dialog-action': async () => {
    const module = await import('@proto.ui/prototypes-base/alert-dialog');
    registerExactPrototype('base-alert-dialog-action', module.alertDialogAction);
  },
  'base-alert-dialog-mask': async () => {
    const module = await import('@proto.ui/prototypes-base/alert-dialog');
    registerExactPrototype('base-alert-dialog-mask', module.alertDialogMask);
  },
  'shadcn-alert-dialog-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/alert-dialog');
    registerExactPrototype('shadcn-alert-dialog-root', module.alertDialogRoot);
  },
  'shadcn-alert-dialog-trigger': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/alert-dialog');
    registerExactPrototype('shadcn-alert-dialog-trigger', module.alertDialogTrigger);
  },
  'shadcn-alert-dialog-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/alert-dialog');
    registerExactPrototype('shadcn-alert-dialog-content', module.alertDialogContent);
  },
  'shadcn-alert-dialog-header': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/alert-dialog');
    registerExactPrototype('shadcn-alert-dialog-header', module.alertDialogHeader);
  },
  'shadcn-alert-dialog-footer': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/alert-dialog');
    registerExactPrototype('shadcn-alert-dialog-footer', module.alertDialogFooter);
  },
  'shadcn-alert-dialog-title': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/alert-dialog');
    registerExactPrototype('shadcn-alert-dialog-title', module.alertDialogTitle);
  },
  'shadcn-alert-dialog-description': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/alert-dialog');
    registerExactPrototype('shadcn-alert-dialog-description', module.alertDialogDescription);
  },
  'shadcn-alert-dialog-cancel': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/alert-dialog');
    registerExactPrototype('shadcn-alert-dialog-cancel', module.alertDialogCancel);
  },
  'shadcn-alert-dialog-action': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/alert-dialog');
    registerExactPrototype('shadcn-alert-dialog-action', module.alertDialogAction);
  },
  'shadcn-alert-dialog-mask': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/alert-dialog');
    registerExactPrototype('shadcn-alert-dialog-mask', module.alertDialogMask);
  },
  'brutalist-alert-dialog-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/alert-dialog');
    registerExactPrototype('brutalist-alert-dialog-root', module.alertDialogRoot);
  },
  'brutalist-alert-dialog-trigger': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/alert-dialog');
    registerExactPrototype('brutalist-alert-dialog-trigger', module.alertDialogTrigger);
  },
  'brutalist-alert-dialog-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/alert-dialog');
    registerExactPrototype('brutalist-alert-dialog-content', module.alertDialogContent);
  },
  'brutalist-alert-dialog-header': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/alert-dialog');
    registerExactPrototype('brutalist-alert-dialog-header', module.alertDialogHeader);
  },
  'brutalist-alert-dialog-footer': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/alert-dialog');
    registerExactPrototype('brutalist-alert-dialog-footer', module.alertDialogFooter);
  },
  'brutalist-alert-dialog-title': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/alert-dialog');
    registerExactPrototype('brutalist-alert-dialog-title', module.alertDialogTitle);
  },
  'brutalist-alert-dialog-description': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/alert-dialog');
    registerExactPrototype('brutalist-alert-dialog-description', module.alertDialogDescription);
  },
  'brutalist-alert-dialog-cancel': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/alert-dialog');
    registerExactPrototype('brutalist-alert-dialog-cancel', module.alertDialogCancel);
  },
  'brutalist-alert-dialog-action': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/alert-dialog');
    registerExactPrototype('brutalist-alert-dialog-action', module.alertDialogAction);
  },
  'brutalist-alert-dialog-mask': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/alert-dialog');
    registerExactPrototype('brutalist-alert-dialog-mask', module.alertDialogMask);
  },
  'duostrap-alert-dialog-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/alert-dialog');
    registerExactPrototype('duostrap-alert-dialog-root', module.alertDialogRoot);
  },
  'duostrap-alert-dialog-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/alert-dialog');
    registerExactPrototype('duostrap-alert-dialog-trigger', module.alertDialogTrigger);
  },
  'duostrap-alert-dialog-footer': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/alert-dialog');
    registerExactPrototype('duostrap-alert-dialog-footer', module.alertDialogFooter);
  },
  'duostrap-alert-dialog-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/alert-dialog');
    registerExactPrototype('duostrap-alert-dialog-content', module.alertDialogContent);
  },
  'duostrap-alert-dialog-title': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/alert-dialog');
    registerExactPrototype('duostrap-alert-dialog-title', module.alertDialogTitle);
  },
  'duostrap-alert-dialog-description': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/alert-dialog');
    registerExactPrototype(
      'duostrap-alert-dialog-description',
      module.alertDialogDescription
    );
  },
  'duostrap-alert-dialog-cancel': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/alert-dialog');
    registerExactPrototype('duostrap-alert-dialog-cancel', module.alertDialogCancel);
  },
  'duostrap-alert-dialog-action': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/alert-dialog');
    registerExactPrototype('duostrap-alert-dialog-action', module.alertDialogAction);
  },
  'duostrap-alert-dialog-mask': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/alert-dialog');
    registerExactPrototype('duostrap-alert-dialog-mask', module.alertDialogMask);
  },
  'liquid-glass-alert-dialog-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/alert-dialog');
    registerExactPrototype('liquid-glass-alert-dialog-root', module.alertDialogRoot);
  },
  'liquid-glass-alert-dialog-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/alert-dialog');
    registerExactPrototype('liquid-glass-alert-dialog-trigger', module.alertDialogTrigger);
  },
  'liquid-glass-alert-dialog-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/alert-dialog');
    registerExactPrototype('liquid-glass-alert-dialog-content', module.alertDialogContent);
  },
  'liquid-glass-alert-dialog-title': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/alert-dialog');
    registerExactPrototype('liquid-glass-alert-dialog-title', module.alertDialogTitle);
  },
  'liquid-glass-alert-dialog-description': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/alert-dialog');
    registerExactPrototype('liquid-glass-alert-dialog-description', module.alertDialogDescription);
  },
  'liquid-glass-alert-dialog-cancel': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/alert-dialog');
    registerExactPrototype('liquid-glass-alert-dialog-cancel', module.alertDialogCancel);
  },
  'liquid-glass-alert-dialog-action': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/alert-dialog');
    registerExactPrototype('liquid-glass-alert-dialog-action', module.alertDialogAction);
  },
  'liquid-glass-alert-dialog-mask': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/alert-dialog');
    registerExactPrototype('liquid-glass-alert-dialog-mask', module.alertDialogMask);
  },
  'base-drawer-root': async () => {
    const module = await import('@proto.ui/prototypes-base/drawer');
    registerExactPrototype('base-drawer-root', module.drawerRoot);
  },
  'base-drawer-trigger': async () => {
    const module = await import('@proto.ui/prototypes-base/drawer');
    registerExactPrototype('base-drawer-trigger', module.drawerTrigger);
  },
  'base-drawer-content': async () => {
    const module = await import('@proto.ui/prototypes-base/drawer');
    registerExactPrototype('base-drawer-content', module.drawerContent);
  },
  'base-drawer-title': async () => {
    const module = await import('@proto.ui/prototypes-base/drawer');
    registerExactPrototype('base-drawer-title', module.drawerTitle);
  },
  'base-drawer-description': async () => {
    const module = await import('@proto.ui/prototypes-base/drawer');
    registerExactPrototype('base-drawer-description', module.drawerDescription);
  },
  'base-drawer-close': async () => {
    const module = await import('@proto.ui/prototypes-base/drawer');
    registerExactPrototype('base-drawer-close', module.drawerClose);
  },
  'base-drawer-mask': async () => {
    const module = await import('@proto.ui/prototypes-base/drawer');
    registerExactPrototype('base-drawer-mask', module.drawerMask);
  },
  'base-drawer-handle': async () => {
    const module = await import('@proto.ui/prototypes-base/drawer');
    registerExactPrototype('base-drawer-handle', module.drawerHandle);
  },
  'shadcn-drawer-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/drawer');
    registerExactPrototype('shadcn-drawer-root', module.drawerRoot);
  },
  'shadcn-drawer-trigger': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/drawer');
    registerExactPrototype('shadcn-drawer-trigger', module.drawerTrigger);
  },
  'shadcn-drawer-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/drawer');
    registerExactPrototype('shadcn-drawer-content', module.drawerContent);
  },
  'shadcn-drawer-title': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/drawer');
    registerExactPrototype('shadcn-drawer-title', module.drawerTitle);
  },
  'shadcn-drawer-description': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/drawer');
    registerExactPrototype('shadcn-drawer-description', module.drawerDescription);
  },
  'shadcn-drawer-close': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/drawer');
    registerExactPrototype('shadcn-drawer-close', module.drawerClose);
  },
  'shadcn-drawer-mask': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/drawer');
    registerExactPrototype('shadcn-drawer-mask', module.drawerMask);
  },
  'shadcn-drawer-header': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/drawer');
    registerExactPrototype('shadcn-drawer-header', module.drawerHeader);
  },
  'shadcn-drawer-footer': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/drawer');
    registerExactPrototype('shadcn-drawer-footer', module.drawerFooter);
  },
  'shadcn-drawer-handle': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/drawer');
    registerExactPrototype('shadcn-drawer-handle', module.drawerHandle);
  },
  'brutalist-drawer-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/drawer');
    registerExactPrototype('brutalist-drawer-root', module.drawerRoot);
  },
  'brutalist-drawer-trigger': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/drawer');
    registerExactPrototype('brutalist-drawer-trigger', module.drawerTrigger);
  },
  'brutalist-drawer-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/drawer');
    registerExactPrototype('brutalist-drawer-content', module.drawerContent);
  },
  'brutalist-drawer-title': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/drawer');
    registerExactPrototype('brutalist-drawer-title', module.drawerTitle);
  },
  'brutalist-drawer-description': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/drawer');
    registerExactPrototype('brutalist-drawer-description', module.drawerDescription);
  },
  'brutalist-drawer-close': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/drawer');
    registerExactPrototype('brutalist-drawer-close', module.drawerClose);
  },
  'brutalist-drawer-mask': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/drawer');
    registerExactPrototype('brutalist-drawer-mask', module.drawerMask);
  },
  'brutalist-drawer-handle': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/drawer');
    registerExactPrototype('brutalist-drawer-handle', module.drawerHandle);
  },
  'brutalist-drawer-header': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/drawer');
    registerExactPrototype('brutalist-drawer-header', module.drawerHeader);
  },
  'brutalist-drawer-footer': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/drawer');
    registerExactPrototype('brutalist-drawer-footer', module.drawerFooter);
  },
  'duostrap-drawer-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/drawer');
    registerExactPrototype('duostrap-drawer-root', module.drawerRoot);
  },
  'duostrap-drawer-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/drawer');
    registerExactPrototype('duostrap-drawer-trigger', module.drawerTrigger);
  },
  'duostrap-drawer-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/drawer');
    registerExactPrototype('duostrap-drawer-content', module.drawerContent);
  },
  'duostrap-drawer-title': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/drawer');
    registerExactPrototype('duostrap-drawer-title', module.drawerTitle);
  },
  'duostrap-drawer-description': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/drawer');
    registerExactPrototype('duostrap-drawer-description', module.drawerDescription);
  },
  'duostrap-drawer-close': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/drawer');
    registerExactPrototype('duostrap-drawer-close', module.drawerClose);
  },
  'duostrap-drawer-mask': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/drawer');
    registerExactPrototype('duostrap-drawer-mask', module.drawerMask);
  },
  'duostrap-drawer-handle': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/drawer');
    registerExactPrototype('duostrap-drawer-handle', module.drawerHandle);
  },
  'liquid-glass-drawer-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/drawer');
    registerExactPrototype('liquid-glass-drawer-root', module.drawerRoot);
  },
  'liquid-glass-drawer-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/drawer');
    registerExactPrototype('liquid-glass-drawer-trigger', module.drawerTrigger);
  },
  'liquid-glass-drawer-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/drawer');
    registerExactPrototype('liquid-glass-drawer-content', module.drawerContent);
  },
  'liquid-glass-drawer-title': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/drawer');
    registerExactPrototype('liquid-glass-drawer-title', module.drawerTitle);
  },
  'liquid-glass-drawer-description': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/drawer');
    registerExactPrototype('liquid-glass-drawer-description', module.drawerDescription);
  },
  'liquid-glass-drawer-close': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/drawer');
    registerExactPrototype('liquid-glass-drawer-close', module.drawerClose);
  },
  'liquid-glass-drawer-mask': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/drawer');
    registerExactPrototype('liquid-glass-drawer-mask', module.drawerMask);
  },
  'liquid-glass-drawer-handle': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/drawer');
    registerExactPrototype('liquid-glass-drawer-handle', module.drawerHandle);
  },
  'base-popover-root': async () => {
    const module = await import('@proto.ui/prototypes-base/popover');
    registerExactPrototype('base-popover-root', module.popoverRoot);
  },
  'base-popover-trigger': async () => {
    const module = await import('@proto.ui/prototypes-base/popover');
    registerExactPrototype('base-popover-trigger', module.popoverTrigger);
  },
  'base-popover-content': async () => {
    const module = await import('@proto.ui/prototypes-base/popover');
    registerExactPrototype('base-popover-content', module.popoverContent);
  },
  'base-popover-title': async () => {
    const module = await import('@proto.ui/prototypes-base/popover');
    registerExactPrototype('base-popover-title', module.popoverTitle);
  },
  'base-popover-description': async () => {
    const module = await import('@proto.ui/prototypes-base/popover');
    registerExactPrototype('base-popover-description', module.popoverDescription);
  },
  'base-popover-close': async () => {
    const module = await import('@proto.ui/prototypes-base/popover');
    registerExactPrototype('base-popover-close', module.popoverClose);
  },
  'shadcn-popover-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/popover');
    registerExactPrototype('shadcn-popover-root', module.popoverRoot);
  },
  'shadcn-popover-trigger': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/popover');
    registerExactPrototype('shadcn-popover-trigger', module.popoverTrigger);
  },
  'shadcn-popover-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/popover');
    registerExactPrototype('shadcn-popover-content', module.popoverContent);
  },
  'shadcn-popover-title': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/popover');
    registerExactPrototype('shadcn-popover-title', module.popoverTitle);
  },
  'shadcn-popover-description': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/popover');
    registerExactPrototype('shadcn-popover-description', module.popoverDescription);
  },
  'shadcn-popover-close': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/popover');
    registerExactPrototype('shadcn-popover-close', module.popoverClose);
  },
  'brutalist-popover-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/popover');
    registerExactPrototype('brutalist-popover-root', module.popoverRoot);
  },
  'brutalist-popover-trigger': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/popover');
    registerExactPrototype('brutalist-popover-trigger', module.popoverTrigger);
  },
  'brutalist-popover-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/popover');
    registerExactPrototype('brutalist-popover-content', module.popoverContent);
  },
  'brutalist-popover-title': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/popover');
    registerExactPrototype('brutalist-popover-title', module.popoverTitle);
  },
  'brutalist-popover-description': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/popover');
    registerExactPrototype('brutalist-popover-description', module.popoverDescription);
  },
  'brutalist-popover-close': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/popover');
    registerExactPrototype('brutalist-popover-close', module.popoverClose);
  },
  'duostrap-popover-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/popover');
    registerExactPrototype('duostrap-popover-root', module.popoverRoot);
  },
  'duostrap-popover-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/popover');
    registerExactPrototype('duostrap-popover-trigger', module.popoverTrigger);
  },
  'duostrap-popover-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/popover');
    registerExactPrototype('duostrap-popover-content', module.popoverContent);
  },
  'duostrap-popover-title': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/popover');
    registerExactPrototype('duostrap-popover-title', module.popoverTitle);
  },
  'duostrap-popover-description': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/popover');
    registerExactPrototype('duostrap-popover-description', module.popoverDescription);
  },
  'duostrap-popover-close': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/popover');
    registerExactPrototype('duostrap-popover-close', module.popoverClose);
  },
  'liquid-glass-popover-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/popover');
    registerExactPrototype('liquid-glass-popover-root', module.popoverRoot);
  },
  'liquid-glass-popover-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/popover');
    registerExactPrototype('liquid-glass-popover-trigger', module.popoverTrigger);
  },
  'liquid-glass-popover-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/popover');
    registerExactPrototype('liquid-glass-popover-content', module.popoverContent);
  },
  'liquid-glass-popover-title': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/popover');
    registerExactPrototype('liquid-glass-popover-title', module.popoverTitle);
  },
  'liquid-glass-popover-description': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/popover');
    registerExactPrototype('liquid-glass-popover-description', module.popoverDescription);
  },
  'liquid-glass-popover-close': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/popover');
    registerExactPrototype('liquid-glass-popover-close', module.popoverClose);
  },
  'base-toggle-group-root': async () => {
    const module = await import('@proto.ui/prototypes-base/toggle-group');
    registerExactPrototype('base-toggle-group-root', module.toggleGroupRoot);
  },
  'base-toggle-group-item': async () => {
    const module = await import('@proto.ui/prototypes-base/toggle-group');
    registerExactPrototype('base-toggle-group-item', module.toggleGroupItem);
  },
  'shadcn-toggle-group-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toggle-group');
    registerExactPrototype('shadcn-toggle-group-root', module.toggleGroupRoot);
  },
  'shadcn-toggle-group-item': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toggle-group');
    registerExactPrototype('shadcn-toggle-group-item', module.toggleGroupItem);
  },
  'brutalist-toggle-group-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toggle-group');
    registerExactPrototype('brutalist-toggle-group-root', module.toggleGroupRoot);
  },
  'brutalist-toggle-group-item': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toggle-group');
    registerExactPrototype('brutalist-toggle-group-item', module.toggleGroupItem);
  },
  'duostrap-toggle-group-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toggle-group');
    registerExactPrototype('duostrap-toggle-group-root', module.toggleGroupRoot);
  },
  'duostrap-toggle-group-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toggle-group');
    registerExactPrototype('duostrap-toggle-group-item', module.toggleGroupItem);
  },
  'liquid-glass-toggle-group-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toggle-group');
    registerExactPrototype('liquid-glass-toggle-group-root', module.toggleGroupRoot);
  },
  'liquid-glass-toggle-group-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toggle-group');
    registerExactPrototype('liquid-glass-toggle-group-item', module.toggleGroupItem);
  },
  'base-toolbar-root': async () => {
    const module = await import('@proto.ui/prototypes-base/toolbar');
    registerExactPrototype('base-toolbar-root', module.toolbarRoot);
  },
  'base-toolbar-button': async () => {
    const module = await import('@proto.ui/prototypes-base/toolbar');
    registerExactPrototype('base-toolbar-button', module.toolbarButton);
  },
  'base-toolbar-separator': async () => {
    const module = await import('@proto.ui/prototypes-base/toolbar');
    registerExactPrototype('base-toolbar-separator', module.toolbarSeparator);
  },
  'shadcn-toolbar-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toolbar');
    registerExactPrototype('shadcn-toolbar-root', module.toolbarRoot);
  },
  'shadcn-toolbar-button': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toolbar');
    registerExactPrototype('shadcn-toolbar-button', module.toolbarButton);
  },
  'shadcn-toolbar-separator': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toolbar');
    registerExactPrototype('shadcn-toolbar-separator', module.toolbarSeparator);
  },
  'brutalist-toolbar-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toolbar');
    registerExactPrototype('brutalist-toolbar-root', module.toolbarRoot);
  },
  'brutalist-toolbar-button': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toolbar');
    registerExactPrototype('brutalist-toolbar-button', module.toolbarButton);
  },
  'brutalist-toolbar-separator': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toolbar');
    registerExactPrototype('brutalist-toolbar-separator', module.toolbarSeparator);
  },
  'duostrap-toolbar-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toolbar');
    registerExactPrototype('duostrap-toolbar-root', module.toolbarRoot);
  },
  'duostrap-toolbar-button': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toolbar');
    registerExactPrototype('duostrap-toolbar-button', module.toolbarButton);
  },
  'duostrap-toolbar-separator': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toolbar');
    registerExactPrototype('duostrap-toolbar-separator', module.toolbarSeparator);
  },
  'liquid-glass-toolbar-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toolbar');
    registerExactPrototype('liquid-glass-toolbar-root', module.toolbarRoot);
  },
  'liquid-glass-toolbar-button': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toolbar');
    registerExactPrototype('liquid-glass-toolbar-button', module.toolbarButton);
  },
  'liquid-glass-toolbar-separator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toolbar');
    registerExactPrototype('liquid-glass-toolbar-separator', module.toolbarSeparator);
  },
  'base-toast-root': async () => {
    const module = await import('@proto.ui/prototypes-base/toast');
    registerExactPrototype('base-toast-root', module.toastRoot);
  },
  'base-toast-viewport': async () => {
    const module = await import('@proto.ui/prototypes-base/toast');
    registerExactPrototype('base-toast-viewport', module.toastViewport);
  },
  'base-toast-title': async () => {
    const module = await import('@proto.ui/prototypes-base/toast');
    registerExactPrototype('base-toast-title', module.toastTitle);
  },
  'base-toast-description': async () => {
    const module = await import('@proto.ui/prototypes-base/toast');
    registerExactPrototype('base-toast-description', module.toastDescription);
  },
  'base-toast-action': async () => {
    const module = await import('@proto.ui/prototypes-base/toast');
    registerExactPrototype('base-toast-action', module.toastAction);
  },
  'base-toast-close': async () => {
    const module = await import('@proto.ui/prototypes-base/toast');
    registerExactPrototype('base-toast-close', module.toastClose);
  },
  'shadcn-toast-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toast');
    registerExactPrototype('shadcn-toast-root', module.toastRoot);
  },
  'shadcn-toast-viewport': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toast');
    registerExactPrototype('shadcn-toast-viewport', module.toastViewport);
  },
  'shadcn-toast-title': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toast');
    registerExactPrototype('shadcn-toast-title', module.toastTitle);
  },
  'shadcn-toast-description': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toast');
    registerExactPrototype('shadcn-toast-description', module.toastDescription);
  },
  'shadcn-toast-action': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toast');
    registerExactPrototype('shadcn-toast-action', module.toastAction);
  },
  'shadcn-toast-close': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/toast');
    registerExactPrototype('shadcn-toast-close', module.toastClose);
  },
  'brutalist-toast-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toast');
    registerExactPrototype('brutalist-toast-root', module.toastRoot);
  },
  'brutalist-toast-viewport': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toast');
    registerExactPrototype('brutalist-toast-viewport', module.toastViewport);
  },
  'brutalist-toast-title': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toast');
    registerExactPrototype('brutalist-toast-title', module.toastTitle);
  },
  'brutalist-toast-description': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toast');
    registerExactPrototype('brutalist-toast-description', module.toastDescription);
  },
  'brutalist-toast-action': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toast');
    registerExactPrototype('brutalist-toast-action', module.toastAction);
  },
  'brutalist-toast-close': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/toast');
    registerExactPrototype('brutalist-toast-close', module.toastClose);
  },
  'duostrap-toast-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toast');
    registerExactPrototype('duostrap-toast-root', module.toastRoot);
  },
  'duostrap-toast-viewport': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toast');
    registerExactPrototype('duostrap-toast-viewport', module.toastViewport);
  },
  'duostrap-toast-title': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toast');
    registerExactPrototype('duostrap-toast-title', module.toastTitle);
  },
  'duostrap-toast-description': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toast');
    registerExactPrototype('duostrap-toast-description', module.toastDescription);
  },
  'duostrap-toast-action': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toast');
    registerExactPrototype('duostrap-toast-action', module.toastAction);
  },
  'duostrap-toast-close': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/toast');
    registerExactPrototype('duostrap-toast-close', module.toastClose);
  },
  'liquid-glass-toast-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toast');
    registerExactPrototype('liquid-glass-toast-root', module.toastRoot);
  },
  'liquid-glass-toast-viewport': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toast');
    registerExactPrototype('liquid-glass-toast-viewport', module.toastViewport);
  },
  'liquid-glass-toast-title': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toast');
    registerExactPrototype('liquid-glass-toast-title', module.toastTitle);
  },
  'liquid-glass-toast-description': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toast');
    registerExactPrototype('liquid-glass-toast-description', module.toastDescription);
  },
  'liquid-glass-toast-action': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toast');
    registerExactPrototype('liquid-glass-toast-action', module.toastAction);
  },
  'liquid-glass-toast-close': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/toast');
    registerExactPrototype('liquid-glass-toast-close', module.toastClose);
  },
  'base-autocomplete-root': async () => {
    const module = await import('@proto.ui/prototypes-base/autocomplete');
    registerExactPrototype('base-autocomplete-root', module.autocompleteRoot);
  },
  'base-autocomplete-input': async () => {
    const module = await import('@proto.ui/prototypes-base/autocomplete');
    registerExactPrototype('base-autocomplete-input', module.autocompleteInput);
  },
  'base-autocomplete-content': async () => {
    const module = await import('@proto.ui/prototypes-base/autocomplete');
    registerExactPrototype('base-autocomplete-content', module.autocompleteContent);
  },
  'base-autocomplete-item': async () => {
    const module = await import('@proto.ui/prototypes-base/autocomplete');
    registerExactPrototype('base-autocomplete-item', module.autocompleteItem);
  },
  'base-autocomplete-empty': async () => {
    const module = await import('@proto.ui/prototypes-base/autocomplete');
    registerExactPrototype('base-autocomplete-empty', module.autocompleteEmpty);
  },
  'base-autocomplete-trigger': async () => {
    const module = await import('@proto.ui/prototypes-base/autocomplete');
    registerExactPrototype('base-autocomplete-trigger', module.autocompleteTrigger);
  },
  'shadcn-autocomplete-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/autocomplete');
    registerExactPrototype('shadcn-autocomplete-root', module.autocompleteRoot);
  },
  'shadcn-autocomplete-input': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/autocomplete');
    registerExactPrototype('shadcn-autocomplete-input', module.autocompleteInput);
  },
  'shadcn-autocomplete-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/autocomplete');
    registerExactPrototype('shadcn-autocomplete-content', module.autocompleteContent);
  },
  'shadcn-autocomplete-item': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/autocomplete');
    registerExactPrototype('shadcn-autocomplete-item', module.autocompleteItem);
  },
  'shadcn-autocomplete-empty': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/autocomplete');
    registerExactPrototype('shadcn-autocomplete-empty', module.autocompleteEmpty);
  },
  'shadcn-autocomplete-trigger': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/autocomplete');
    registerExactPrototype('shadcn-autocomplete-trigger', module.autocompleteTrigger);
  },
  'brutalist-autocomplete-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/autocomplete');
    registerExactPrototype('brutalist-autocomplete-root', module.autocompleteRoot);
  },
  'brutalist-autocomplete-input': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/autocomplete');
    registerExactPrototype('brutalist-autocomplete-input', module.autocompleteInput);
  },
  'brutalist-autocomplete-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/autocomplete');
    registerExactPrototype('brutalist-autocomplete-content', module.autocompleteContent);
  },
  'brutalist-autocomplete-item': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/autocomplete');
    registerExactPrototype('brutalist-autocomplete-item', module.autocompleteItem);
  },
  'brutalist-autocomplete-empty': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/autocomplete');
    registerExactPrototype('brutalist-autocomplete-empty', module.autocompleteEmpty);
  },
  'brutalist-autocomplete-trigger': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/autocomplete');
    registerExactPrototype('brutalist-autocomplete-trigger', module.autocompleteTrigger);
  },
  'duostrap-autocomplete-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/autocomplete');
    registerExactPrototype('duostrap-autocomplete-root', module.autocompleteRoot);
  },
  'duostrap-autocomplete-input': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/autocomplete');
    registerExactPrototype('duostrap-autocomplete-input', module.autocompleteInput);
  },
  'duostrap-autocomplete-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/autocomplete');
    registerExactPrototype('duostrap-autocomplete-content', module.autocompleteContent);
  },
  'duostrap-autocomplete-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/autocomplete');
    registerExactPrototype('duostrap-autocomplete-item', module.autocompleteItem);
  },
  'duostrap-autocomplete-empty': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/autocomplete');
    registerExactPrototype('duostrap-autocomplete-empty', module.autocompleteEmpty);
  },
  'duostrap-autocomplete-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/autocomplete');
    registerExactPrototype('duostrap-autocomplete-trigger', module.autocompleteTrigger);
  },
  'liquid-glass-autocomplete-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/autocomplete');
    registerExactPrototype('liquid-glass-autocomplete-root', module.autocompleteRoot);
  },
  'liquid-glass-autocomplete-input': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/autocomplete');
    registerExactPrototype('liquid-glass-autocomplete-input', module.autocompleteInput);
  },
  'liquid-glass-autocomplete-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/autocomplete');
    registerExactPrototype('liquid-glass-autocomplete-content', module.autocompleteContent);
  },
  'liquid-glass-autocomplete-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/autocomplete');
    registerExactPrototype('liquid-glass-autocomplete-item', module.autocompleteItem);
  },
  'liquid-glass-autocomplete-empty': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/autocomplete');
    registerExactPrototype('liquid-glass-autocomplete-empty', module.autocompleteEmpty);
  },
  'liquid-glass-autocomplete-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/autocomplete');
    registerExactPrototype('liquid-glass-autocomplete-trigger', module.autocompleteTrigger);
  },
  'base-combobox-root': async () => {
    const module = await import('@proto.ui/prototypes-base/combobox');
    registerExactPrototype('base-combobox-root', module.comboboxRoot);
  },
  'base-combobox-input': async () => {
    const module = await import('@proto.ui/prototypes-base/combobox');
    registerExactPrototype('base-combobox-input', module.comboboxInput);
  },
  'base-combobox-content': async () => {
    const module = await import('@proto.ui/prototypes-base/combobox');
    registerExactPrototype('base-combobox-content', module.comboboxContent);
  },
  'base-combobox-item': async () => {
    const module = await import('@proto.ui/prototypes-base/combobox');
    registerExactPrototype('base-combobox-item', module.comboboxItem);
  },
  'base-combobox-empty': async () => {
    const module = await import('@proto.ui/prototypes-base/combobox');
    registerExactPrototype('base-combobox-empty', module.comboboxEmpty);
  },
  'base-combobox-trigger': async () => {
    const module = await import('@proto.ui/prototypes-base/combobox');
    registerExactPrototype('base-combobox-trigger', module.comboboxTrigger);
  },
  'shadcn-combobox-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/combobox');
    registerExactPrototype('shadcn-combobox-root', module.comboboxRoot);
  },
  'shadcn-combobox-input': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/combobox');
    registerExactPrototype('shadcn-combobox-input', module.comboboxInput);
  },
  'shadcn-combobox-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/combobox');
    registerExactPrototype('shadcn-combobox-content', module.comboboxContent);
  },
  'shadcn-combobox-item': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/combobox');
    registerExactPrototype('shadcn-combobox-item', module.comboboxItem);
  },
  'shadcn-combobox-empty': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/combobox');
    registerExactPrototype('shadcn-combobox-empty', module.comboboxEmpty);
  },
  'shadcn-combobox-trigger': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/combobox');
    registerExactPrototype('shadcn-combobox-trigger', module.comboboxTrigger);
  },
  'brutalist-combobox-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/combobox');
    registerExactPrototype('brutalist-combobox-root', module.comboboxRoot);
  },
  'brutalist-combobox-input': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/combobox');
    registerExactPrototype('brutalist-combobox-input', module.comboboxInput);
  },
  'brutalist-combobox-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/combobox');
    registerExactPrototype('brutalist-combobox-content', module.comboboxContent);
  },
  'brutalist-combobox-item': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/combobox');
    registerExactPrototype('brutalist-combobox-item', module.comboboxItem);
  },
  'brutalist-combobox-empty': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/combobox');
    registerExactPrototype('brutalist-combobox-empty', module.comboboxEmpty);
  },
  'brutalist-combobox-trigger': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/combobox');
    registerExactPrototype('brutalist-combobox-trigger', module.comboboxTrigger);
  },
  'duostrap-combobox-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/combobox');
    registerExactPrototype('duostrap-combobox-root', module.comboboxRoot);
  },
  'duostrap-combobox-input': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/combobox');
    registerExactPrototype('duostrap-combobox-input', module.comboboxInput);
  },
  'duostrap-combobox-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/combobox');
    registerExactPrototype('duostrap-combobox-content', module.comboboxContent);
  },
  'duostrap-combobox-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/combobox');
    registerExactPrototype('duostrap-combobox-item', module.comboboxItem);
  },
  'duostrap-combobox-empty': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/combobox');
    registerExactPrototype('duostrap-combobox-empty', module.comboboxEmpty);
  },
  'duostrap-combobox-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/combobox');
    registerExactPrototype('duostrap-combobox-trigger', module.comboboxTrigger);
  },
  'liquid-glass-combobox-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/combobox');
    registerExactPrototype('liquid-glass-combobox-root', module.comboboxRoot);
  },
  'liquid-glass-combobox-input': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/combobox');
    registerExactPrototype('liquid-glass-combobox-input', module.comboboxInput);
  },
  'liquid-glass-combobox-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/combobox');
    registerExactPrototype('liquid-glass-combobox-content', module.comboboxContent);
  },
  'liquid-glass-combobox-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/combobox');
    registerExactPrototype('liquid-glass-combobox-item', module.comboboxItem);
  },
  'liquid-glass-combobox-empty': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/combobox');
    registerExactPrototype('liquid-glass-combobox-empty', module.comboboxEmpty);
  },
  'liquid-glass-combobox-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/combobox');
    registerExactPrototype('liquid-glass-combobox-trigger', module.comboboxTrigger);
  },
  ...collectionLoaders(
    'base',
    'autocomplete',
    () => import('@proto.ui/prototypes-base/autocomplete')
  ),
  ...collectionLoaders(
    'shadcn',
    'autocomplete',
    () => import('@proto.ui/prototypes-shadcn/autocomplete')
  ),
  ...collectionLoaders(
    'brutalist',
    'autocomplete',
    () => import('@proto.ui/prototypes-brutalist/autocomplete')
  ),
  ...collectionLoaders(
    'duostrap',
    'autocomplete',
    () => import('@proto.ui/prototypes-duostrap/autocomplete')
  ),
  ...collectionLoaders(
    'liquid-glass',
    'autocomplete',
    () => import('@proto.ui/prototypes-liquid-glass/autocomplete')
  ),
  ...collectionLoaders('base', 'combobox', () => import('@proto.ui/prototypes-base/combobox')),
  ...collectionLoaders('shadcn', 'combobox', () => import('@proto.ui/prototypes-shadcn/combobox')),
  ...collectionLoaders(
    'brutalist',
    'combobox',
    () => import('@proto.ui/prototypes-brutalist/combobox')
  ),
  ...collectionLoaders(
    'duostrap',
    'combobox',
    () => import('@proto.ui/prototypes-duostrap/combobox')
  ),
  ...collectionLoaders(
    'liquid-glass',
    'combobox',
    () => import('@proto.ui/prototypes-liquid-glass/combobox')
  ),
  ...collectionLoaders('base', 'command', () => import('@proto.ui/prototypes-base/command')),
  ...collectionLoaders('shadcn', 'command', () => import('@proto.ui/prototypes-shadcn/command')),
  ...collectionLoaders(
    'brutalist',
    'command',
    () => import('@proto.ui/prototypes-brutalist/command')
  ),
  ...collectionLoaders(
    'duostrap',
    'command',
    () => import('@proto.ui/prototypes-duostrap/command')
  ),
  ...collectionLoaders(
    'liquid-glass',
    'command',
    () => import('@proto.ui/prototypes-liquid-glass/command')
  ),
  'base-command-root': async () => {
    const module = await import('@proto.ui/prototypes-base/command');
    registerExactPrototype('base-command-root', module.commandRoot);
  },
  'base-command-input': async () => {
    const module = await import('@proto.ui/prototypes-base/command');
    registerExactPrototype('base-command-input', module.commandInput);
  },
  'base-command-content': async () => {
    const module = await import('@proto.ui/prototypes-base/command');
    registerExactPrototype('base-command-content', module.commandContent);
  },
  'base-command-item': async () => {
    const module = await import('@proto.ui/prototypes-base/command');
    registerExactPrototype('base-command-item', module.commandItem);
  },
  'base-command-empty': async () => {
    const module = await import('@proto.ui/prototypes-base/command');
    registerExactPrototype('base-command-empty', module.commandEmpty);
  },
  'shadcn-command-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/command');
    registerExactPrototype('shadcn-command-root', module.commandRoot);
  },
  'shadcn-command-input': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/command');
    registerExactPrototype('shadcn-command-input', module.commandInput);
  },
  'shadcn-command-input-wrapper': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/command');
    registerExactPrototype('shadcn-command-input-wrapper', module.commandInputWrapper);
  },
  'shadcn-input-shell': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/input-shell');
    registerExactPrototype('shadcn-input-shell', module.inputShell);
  },
  'shadcn-command-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/command');
    registerExactPrototype('shadcn-command-content', module.commandContent);
  },
  'shadcn-command-item': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/command');
    registerExactPrototype('shadcn-command-item', module.commandItem);
  },
  'shadcn-command-empty': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/command');
    registerExactPrototype('shadcn-command-empty', module.commandEmpty);
  },
  'brutalist-command-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/command');
    registerExactPrototype('brutalist-command-root', module.commandRoot);
  },
  'brutalist-command-input': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/command');
    registerExactPrototype('brutalist-command-input', module.commandInput);
  },
  'brutalist-command-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/command');
    registerExactPrototype('brutalist-command-content', module.commandContent);
  },
  'brutalist-command-item': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/command');
    registerExactPrototype('brutalist-command-item', module.commandItem);
  },
  'brutalist-command-empty': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/command');
    registerExactPrototype('brutalist-command-empty', module.commandEmpty);
  },
  'duostrap-command-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/command');
    registerExactPrototype('duostrap-command-root', module.commandRoot);
  },
  'duostrap-command-input': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/command');
    registerExactPrototype('duostrap-command-input', module.commandInput);
  },
  'duostrap-command-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/command');
    registerExactPrototype('duostrap-command-content', module.commandContent);
  },
  'duostrap-command-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/command');
    registerExactPrototype('duostrap-command-item', module.commandItem);
  },
  'duostrap-command-empty': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/command');
    registerExactPrototype('duostrap-command-empty', module.commandEmpty);
  },
  'liquid-glass-command-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/command');
    registerExactPrototype('liquid-glass-command-root', module.commandRoot);
  },
  'liquid-glass-command-input': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/command');
    registerExactPrototype('liquid-glass-command-input', module.commandInput);
  },
  'liquid-glass-command-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/command');
    registerExactPrototype('liquid-glass-command-content', module.commandContent);
  },
  'liquid-glass-command-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/command');
    registerExactPrototype('liquid-glass-command-item', module.commandItem);
  },
  'liquid-glass-command-empty': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/command');
    registerExactPrototype('liquid-glass-command-empty', module.commandEmpty);
  },
  'base-menubar-root': async () => {
    const module = await import('@proto.ui/prototypes-base/menubar');
    registerExactPrototype('base-menubar-root', module.menubarRoot);
  },
  'base-menubar-trigger': async () => {
    const module = await import('@proto.ui/prototypes-base/menubar');
    registerExactPrototype('base-menubar-trigger', module.menubarTrigger);
  },
  'base-menubar-content': async () => {
    const module = await import('@proto.ui/prototypes-base/menubar');
    registerExactPrototype('base-menubar-content', module.menubarContent);
  },
  'base-menubar-item': async () => {
    const module = await import('@proto.ui/prototypes-base/menubar');
    registerExactPrototype('base-menubar-item', module.menubarItem);
  },
  'shadcn-menubar-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/menubar');
    registerExactPrototype('shadcn-menubar-root', module.menubarRoot);
  },
  'shadcn-menubar-trigger': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/menubar');
    registerExactPrototype('shadcn-menubar-trigger', module.menubarTrigger);
  },
  'shadcn-menubar-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/menubar');
    registerExactPrototype('shadcn-menubar-content', module.menubarContent);
  },
  'shadcn-menubar-item': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/menubar');
    registerExactPrototype('shadcn-menubar-item', module.menubarItem);
  },
  'brutalist-menubar-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/menubar');
    registerExactPrototype('brutalist-menubar-root', module.menubarRoot);
  },
  'brutalist-menubar-trigger': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/menubar');
    registerExactPrototype('brutalist-menubar-trigger', module.menubarTrigger);
  },
  'brutalist-menubar-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/menubar');
    registerExactPrototype('brutalist-menubar-content', module.menubarContent);
  },
  'brutalist-menubar-item': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/menubar');
    registerExactPrototype('brutalist-menubar-item', module.menubarItem);
  },
  'duostrap-menubar-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/menubar');
    registerExactPrototype('duostrap-menubar-root', module.menubarRoot);
  },
  'duostrap-menubar-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/menubar');
    registerExactPrototype('duostrap-menubar-trigger', module.menubarTrigger);
  },
  'duostrap-menubar-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/menubar');
    registerExactPrototype('duostrap-menubar-content', module.menubarContent);
  },
  'duostrap-menubar-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/menubar');
    registerExactPrototype('duostrap-menubar-item', module.menubarItem);
  },
  'liquid-glass-menubar-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/menubar');
    registerExactPrototype('liquid-glass-menubar-root', module.menubarRoot);
  },
  'liquid-glass-menubar-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/menubar');
    registerExactPrototype('liquid-glass-menubar-trigger', module.menubarTrigger);
  },
  'liquid-glass-menubar-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/menubar');
    registerExactPrototype('liquid-glass-menubar-content', module.menubarContent);
  },
  'liquid-glass-menubar-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/menubar');
    registerExactPrototype('liquid-glass-menubar-item', module.menubarItem);
  },
  'base-navigation-menu-root': async () => {
    const module = await import('@proto.ui/prototypes-base/navigation-menu');
    registerExactPrototype('base-navigation-menu-root', module.navigationMenuRoot);
  },
  'base-navigation-menu-trigger': async () => {
    const module = await import('@proto.ui/prototypes-base/navigation-menu');
    registerExactPrototype('base-navigation-menu-trigger', module.navigationMenuTrigger);
  },
  'base-navigation-menu-content': async () => {
    const module = await import('@proto.ui/prototypes-base/navigation-menu');
    registerExactPrototype('base-navigation-menu-content', module.navigationMenuContent);
  },
  'base-navigation-menu-item': async () => {
    const module = await import('@proto.ui/prototypes-base/navigation-menu');
    registerExactPrototype('base-navigation-menu-item', module.navigationMenuItem);
  },
  'base-navigation-menu-link': async () => {
    const module = await import('@proto.ui/prototypes-base/navigation-menu');
    registerExactPrototype('base-navigation-menu-link', module.navigationMenuLink);
  },
  'shadcn-navigation-menu-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/navigation-menu');
    registerExactPrototype('shadcn-navigation-menu-root', module.navigationMenuRoot);
  },
  'shadcn-navigation-menu-trigger': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/navigation-menu');
    registerExactPrototype('shadcn-navigation-menu-trigger', module.navigationMenuTrigger);
  },
  'shadcn-navigation-menu-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/navigation-menu');
    registerExactPrototype('shadcn-navigation-menu-content', module.navigationMenuContent);
  },
  'shadcn-navigation-menu-item': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/navigation-menu');
    registerExactPrototype('shadcn-navigation-menu-item', module.navigationMenuItem);
  },
  'shadcn-navigation-menu-link': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/navigation-menu');
    registerExactPrototype('shadcn-navigation-menu-link', module.navigationMenuLink);
  },
  'brutalist-navigation-menu-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/navigation-menu');
    registerExactPrototype('brutalist-navigation-menu-root', module.navigationMenuRoot);
  },
  'brutalist-navigation-menu-trigger': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/navigation-menu');
    registerExactPrototype('brutalist-navigation-menu-trigger', module.navigationMenuTrigger);
  },
  'brutalist-navigation-menu-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/navigation-menu');
    registerExactPrototype('brutalist-navigation-menu-content', module.navigationMenuContent);
  },
  'brutalist-navigation-menu-item': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/navigation-menu');
    registerExactPrototype('brutalist-navigation-menu-item', module.navigationMenuItem);
  },
  'brutalist-navigation-menu-link': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/navigation-menu');
    registerExactPrototype('brutalist-navigation-menu-link', module.navigationMenuLink);
  },
  'duostrap-navigation-menu-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/navigation-menu');
    registerExactPrototype('duostrap-navigation-menu-root', module.navigationMenuRoot);
  },
  'duostrap-navigation-menu-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/navigation-menu');
    registerExactPrototype('duostrap-navigation-menu-trigger', module.navigationMenuTrigger);
  },
  'duostrap-navigation-menu-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/navigation-menu');
    registerExactPrototype('duostrap-navigation-menu-content', module.navigationMenuContent);
  },
  'duostrap-navigation-menu-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/navigation-menu');
    registerExactPrototype('duostrap-navigation-menu-item', module.navigationMenuItem);
  },
  'duostrap-navigation-menu-link': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/navigation-menu');
    registerExactPrototype('duostrap-navigation-menu-link', module.navigationMenuLink);
  },
  'liquid-glass-navigation-menu-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/navigation-menu');
    registerExactPrototype('liquid-glass-navigation-menu-root', module.navigationMenuRoot);
  },
  'liquid-glass-navigation-menu-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/navigation-menu');
    registerExactPrototype('liquid-glass-navigation-menu-trigger', module.navigationMenuTrigger);
  },
  'liquid-glass-navigation-menu-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/navigation-menu');
    registerExactPrototype('liquid-glass-navigation-menu-content', module.navigationMenuContent);
  },
  'liquid-glass-navigation-menu-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/navigation-menu');
    registerExactPrototype('liquid-glass-navigation-menu-item', module.navigationMenuItem);
  },
  'liquid-glass-navigation-menu-link': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/navigation-menu');
    registerExactPrototype('liquid-glass-navigation-menu-link', module.navigationMenuLink);
  },
  'base-context-menu-root': async () => {
    const module = await import('@proto.ui/prototypes-base/context-menu');
    registerExactPrototype('base-context-menu-root', module.contextMenuRoot);
  },
  'base-context-menu-trigger': async () => {
    const module = await import('@proto.ui/prototypes-base/context-menu');
    registerExactPrototype('base-context-menu-trigger', module.contextMenuTrigger);
  },
  'base-context-menu-content': async () => {
    const module = await import('@proto.ui/prototypes-base/context-menu');
    registerExactPrototype('base-context-menu-content', module.contextMenuContent);
  },
  'base-context-menu-item': async () => {
    const module = await import('@proto.ui/prototypes-base/context-menu');
    registerExactPrototype('base-context-menu-item', module.contextMenuItem);
  },
  'shadcn-context-menu-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/context-menu');
    registerExactPrototype('shadcn-context-menu-root', module.contextMenuRoot);
  },
  'shadcn-context-menu-trigger': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/context-menu');
    registerExactPrototype('shadcn-context-menu-trigger', module.contextMenuTrigger);
  },
  'shadcn-context-menu-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/context-menu');
    registerExactPrototype('shadcn-context-menu-content', module.contextMenuContent);
  },
  'shadcn-context-menu-item': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/context-menu');
    registerExactPrototype('shadcn-context-menu-item', module.contextMenuItem);
  },
  'brutalist-context-menu-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/context-menu');
    registerExactPrototype('brutalist-context-menu-root', module.contextMenuRoot);
  },
  'brutalist-context-menu-trigger': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/context-menu');
    registerExactPrototype('brutalist-context-menu-trigger', module.contextMenuTrigger);
  },
  'brutalist-context-menu-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/context-menu');
    registerExactPrototype('brutalist-context-menu-content', module.contextMenuContent);
  },
  'brutalist-context-menu-item': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/context-menu');
    registerExactPrototype('brutalist-context-menu-item', module.contextMenuItem);
  },
  'duostrap-context-menu-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/context-menu');
    registerExactPrototype('duostrap-context-menu-root', module.contextMenuRoot);
  },
  'duostrap-context-menu-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/context-menu');
    registerExactPrototype('duostrap-context-menu-trigger', module.contextMenuTrigger);
  },
  'duostrap-context-menu-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/context-menu');
    registerExactPrototype('duostrap-context-menu-content', module.contextMenuContent);
  },
  'duostrap-context-menu-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/context-menu');
    registerExactPrototype('duostrap-context-menu-item', module.contextMenuItem);
  },
  'liquid-glass-context-menu-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/context-menu');
    registerExactPrototype('liquid-glass-context-menu-root', module.contextMenuRoot);
  },
  'liquid-glass-context-menu-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/context-menu');
    registerExactPrototype('liquid-glass-context-menu-trigger', module.contextMenuTrigger);
  },
  'liquid-glass-context-menu-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/context-menu');
    registerExactPrototype('liquid-glass-context-menu-content', module.contextMenuContent);
  },
  'liquid-glass-context-menu-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/context-menu');
    registerExactPrototype('liquid-glass-context-menu-item', module.contextMenuItem);
  },
  'base-progress-root': async () => {
    const module = await import('@proto.ui/prototypes-base/progress');
    registerExactPrototype('base-progress-root', module.progressRoot);
  },
  'base-progress-label': async () => {
    const module = await import('@proto.ui/prototypes-base/progress');
    registerExactPrototype('base-progress-label', module.progressLabel);
  },
  'base-progress-track': async () => {
    const module = await import('@proto.ui/prototypes-base/progress');
    registerExactPrototype('base-progress-track', module.progressTrack);
  },
  'base-progress-indicator': async () => {
    const module = await import('@proto.ui/prototypes-base/progress');
    registerExactPrototype('base-progress-indicator', module.progressIndicator);
  },
  'base-progress-value': async () => {
    const module = await import('@proto.ui/prototypes-base/progress');
    registerExactPrototype('base-progress-value', module.progressValue);
  },
  'base-meter-root': async () => {
    const module = await import('@proto.ui/prototypes-base/meter');
    registerExactPrototype('base-meter-root', module.meterRoot);
  },
  'base-meter-label': async () => {
    const module = await import('@proto.ui/prototypes-base/meter');
    registerExactPrototype('base-meter-label', module.meterLabel);
  },
  'base-meter-track': async () => {
    const module = await import('@proto.ui/prototypes-base/meter');
    registerExactPrototype('base-meter-track', module.meterTrack);
  },
  'base-meter-indicator': async () => {
    const module = await import('@proto.ui/prototypes-base/meter');
    registerExactPrototype('base-meter-indicator', module.meterIndicator);
  },
  'base-meter-value': async () => {
    const module = await import('@proto.ui/prototypes-base/meter');
    registerExactPrototype('base-meter-value', module.meterValue);
  },
  'base-fieldset-root': async () => {
    const module = await import('@proto.ui/prototypes-base/fieldset');
    registerExactPrototype('base-fieldset-root', module.fieldsetRoot);
  },
  'base-fieldset-legend': async () => {
    const module = await import('@proto.ui/prototypes-base/fieldset');
    registerExactPrototype('base-fieldset-legend', module.fieldsetLegend);
  },
  'base-fieldset-description': async () => {
    const module = await import('@proto.ui/prototypes-base/fieldset');
    registerExactPrototype('base-fieldset-description', module.fieldsetDescription);
  },
  'base-form-root': async () => {
    const module = await import('@proto.ui/prototypes-base/form');
    registerExactPrototype('base-form-root', module.formRoot);
  },
  'base-form-field': async () => {
    const module = await import('@proto.ui/prototypes-base/form');
    registerExactPrototype('base-form-field', module.formField);
  },
  'base-form-submit': async () => {
    const module = await import('@proto.ui/prototypes-base/form');
    registerExactPrototype('base-form-submit', module.formSubmit);
  },
  'base-form-reset': async () => {
    const module = await import('@proto.ui/prototypes-base/form');
    registerExactPrototype('base-form-reset', module.formReset);
  },
  'base-checkbox-group-root': async () => {
    const module = await import('@proto.ui/prototypes-base/checkbox-group');
    registerExactPrototype('base-checkbox-group-root', module.checkboxGroupRoot);
  },
  'base-checkbox-group-item': async () => {
    const module = await import('@proto.ui/prototypes-base/checkbox-group');
    registerExactPrototype('base-checkbox-group-item', module.checkboxGroupItem);
  },
  'base-checkbox-group-all': async () => {
    const module = await import('@proto.ui/prototypes-base/checkbox-group');
    registerExactPrototype('base-checkbox-group-all', module.checkboxGroupAll);
  },
  'base-slider-root': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-root', module.sliderRoot);
  },
  'base-slider-label': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-label', module.sliderLabel);
  },
  'base-slider-track': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-track', module.sliderTrack);
  },
  'base-slider-indicator': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-indicator', module.sliderIndicator);
  },
  'base-slider-thumb': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-thumb', module.sliderThumb);
  },
  'base-slider-value': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-value', module.sliderValue);
  },
  'base-slider-values-root': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-values-root', module.sliderValuesRoot);
  },
  'base-slider-values-track': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-values-track', module.sliderValuesTrack);
  },
  'base-slider-values-thumb': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-values-thumb', module.sliderValuesThumb);
  },
  'base-slider-values-indicator': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-values-indicator', module.sliderValuesIndicator);
  },
  'base-slider-values-label': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-values-label', module.sliderValuesLabel);
  },
  'base-slider-values-value': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-values-value', module.sliderValuesValue);
  },
  'base-slider-field-thumb': async () => {
    const module = await import('@proto.ui/prototypes-base/slider');
    registerExactPrototype('base-slider-field-thumb', module.sliderFieldThumb);
  },
  'base-number-field-root': async () => {
    const module = await import('@proto.ui/prototypes-base/number-field');
    registerExactPrototype('base-number-field-root', module.numberFieldRoot);
  },
  'base-number-field-label': async () => {
    const module = await import('@proto.ui/prototypes-base/number-field');
    registerExactPrototype('base-number-field-label', module.numberFieldLabel);
  },
  'base-number-field-input': async () => {
    const module = await import('@proto.ui/prototypes-base/number-field');
    registerExactPrototype('base-number-field-input', module.numberFieldInput);
  },
  'base-number-field-increment': async () => {
    const module = await import('@proto.ui/prototypes-base/number-field');
    registerExactPrototype('base-number-field-increment', module.numberFieldIncrement);
  },
  'base-number-field-decrement': async () => {
    const module = await import('@proto.ui/prototypes-base/number-field');
    registerExactPrototype('base-number-field-decrement', module.numberFieldDecrement);
  },
  'base-number-field-control': async () => {
    const module = await import('@proto.ui/prototypes-base/number-field');
    registerExactPrototype('base-number-field-control', module.numberFieldControl);
  },
  'base-input-otp-root': async () => {
    const module = await import('@proto.ui/prototypes-base/input-otp');
    registerExactPrototype('base-input-otp-root', module.inputOtpRoot);
  },
  'base-input-otp-input': async () => {
    const module = await import('@proto.ui/prototypes-base/input-otp');
    registerExactPrototype('base-input-otp-input', module.inputOtpInput);
  },
  'base-input-otp-slot': async () => {
    const module = await import('@proto.ui/prototypes-base/input-otp');
    registerExactPrototype('base-input-otp-slot', module.inputOtpSlot);
  },
  'base-input-otp-separator': async () => {
    const module = await import('@proto.ui/prototypes-base/input-otp');
    registerExactPrototype('base-input-otp-separator', module.inputOtpSeparator);
  },
  'base-input-otp-control': async () => {
    const module = await import('@proto.ui/prototypes-base/input-otp');
    registerExactPrototype('base-input-otp-control', module.inputOtpControl);
  },
  'shadcn-progress-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/progress');
    registerExactPrototype('shadcn-progress-root', module.progressRoot);
  },
  'shadcn-progress-label': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/progress');
    registerExactPrototype('shadcn-progress-label', module.progressLabel);
  },
  'shadcn-progress-track': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/progress');
    registerExactPrototype('shadcn-progress-track', module.progressTrack);
  },
  'shadcn-progress-indicator': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/progress');
    registerExactPrototype('shadcn-progress-indicator', module.progressIndicator);
  },
  'shadcn-progress-value': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/progress');
    registerExactPrototype('shadcn-progress-value', module.progressValue);
  },
  'shadcn-meter-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/meter');
    registerExactPrototype('shadcn-meter-root', module.meterRoot);
  },
  'shadcn-meter-label': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/meter');
    registerExactPrototype('shadcn-meter-label', module.meterLabel);
  },
  'shadcn-meter-track': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/meter');
    registerExactPrototype('shadcn-meter-track', module.meterTrack);
  },
  'shadcn-meter-indicator': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/meter');
    registerExactPrototype('shadcn-meter-indicator', module.meterIndicator);
  },
  'shadcn-meter-value': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/meter');
    registerExactPrototype('shadcn-meter-value', module.meterValue);
  },
  'shadcn-fieldset-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/fieldset');
    registerExactPrototype('shadcn-fieldset-root', module.fieldsetRoot);
  },
  'shadcn-fieldset-legend': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/fieldset');
    registerExactPrototype('shadcn-fieldset-legend', module.fieldsetLegend);
  },
  'shadcn-fieldset-description': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/fieldset');
    registerExactPrototype('shadcn-fieldset-description', module.fieldsetDescription);
  },
  'shadcn-form-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/form');
    registerExactPrototype('shadcn-form-root', module.formRoot);
  },
  'shadcn-form-field': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/form');
    registerExactPrototype('shadcn-form-field', module.formField);
  },
  'shadcn-form-submit': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/form');
    registerExactPrototype('shadcn-form-submit', module.formSubmit);
  },
  'shadcn-form-reset': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/form');
    registerExactPrototype('shadcn-form-reset', module.formReset);
  },
  'shadcn-checkbox-group-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/checkbox-group');
    registerExactPrototype('shadcn-checkbox-group-root', module.checkboxGroupRoot);
  },
  'shadcn-checkbox-group-item': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/checkbox-group');
    registerExactPrototype('shadcn-checkbox-group-item', module.checkboxGroupItem);
  },
  'shadcn-checkbox-group-all': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/checkbox-group');
    registerExactPrototype('shadcn-checkbox-group-all', module.checkboxGroupAll);
  },
  'shadcn-slider-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-root', module.sliderRoot);
  },
  'shadcn-slider-label': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-label', module.sliderLabel);
  },
  'shadcn-slider-track': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-track', module.sliderTrack);
  },
  'shadcn-slider-indicator': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-indicator', module.sliderIndicator);
  },
  'shadcn-slider-thumb': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-thumb', module.sliderThumb);
  },
  'shadcn-slider-value': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-value', module.sliderValue);
  },
  'shadcn-slider-field-thumb': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/slider');
    registerExactPrototype('shadcn-slider-field-thumb', module.sliderFieldThumb);
  },
  'shadcn-number-field-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/number-field');
    registerExactPrototype('shadcn-number-field-root', module.numberFieldRoot);
  },
  'shadcn-number-field-label': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/number-field');
    registerExactPrototype('shadcn-number-field-label', module.numberFieldLabel);
  },
  'shadcn-number-field-input': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/number-field');
    registerExactPrototype('shadcn-number-field-input', module.numberFieldInput);
  },
  'shadcn-number-field-increment': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/number-field');
    registerExactPrototype('shadcn-number-field-increment', module.numberFieldIncrement);
  },
  'shadcn-number-field-decrement': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/number-field');
    registerExactPrototype('shadcn-number-field-decrement', module.numberFieldDecrement);
  },
  'shadcn-number-field-control': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/number-field');
    registerExactPrototype('shadcn-number-field-control', module.numberFieldControl);
  },
  'shadcn-input-otp-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/input-otp');
    registerExactPrototype('shadcn-input-otp-root', module.inputOtpRoot);
  },
  'shadcn-input-otp-input': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/input-otp');
    registerExactPrototype('shadcn-input-otp-input', module.inputOtpInput);
  },
  'shadcn-input-otp-slot': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/input-otp');
    registerExactPrototype('shadcn-input-otp-slot', module.inputOtpSlot);
  },
  'shadcn-input-otp-separator': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/input-otp');
    registerExactPrototype('shadcn-input-otp-separator', module.inputOtpSeparator);
  },
  'shadcn-input-otp-control': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/input-otp');
    registerExactPrototype('shadcn-input-otp-control', module.inputOtpControl);
  },
  'brutalist-progress-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/progress');
    registerExactPrototype('brutalist-progress-root', module.progressRoot);
  },
  'brutalist-progress-label': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/progress');
    registerExactPrototype('brutalist-progress-label', module.progressLabel);
  },
  'brutalist-progress-track': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/progress');
    registerExactPrototype('brutalist-progress-track', module.progressTrack);
  },
  'brutalist-progress-indicator': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/progress');
    registerExactPrototype('brutalist-progress-indicator', module.progressIndicator);
  },
  'brutalist-progress-value': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/progress');
    registerExactPrototype('brutalist-progress-value', module.progressValue);
  },
  'brutalist-meter-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/meter');
    registerExactPrototype('brutalist-meter-root', module.meterRoot);
  },
  'brutalist-meter-label': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/meter');
    registerExactPrototype('brutalist-meter-label', module.meterLabel);
  },
  'brutalist-meter-track': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/meter');
    registerExactPrototype('brutalist-meter-track', module.meterTrack);
  },
  'brutalist-meter-indicator': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/meter');
    registerExactPrototype('brutalist-meter-indicator', module.meterIndicator);
  },
  'brutalist-meter-value': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/meter');
    registerExactPrototype('brutalist-meter-value', module.meterValue);
  },
  'brutalist-fieldset-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/fieldset');
    registerExactPrototype('brutalist-fieldset-root', module.fieldsetRoot);
  },
  'brutalist-fieldset-legend': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/fieldset');
    registerExactPrototype('brutalist-fieldset-legend', module.fieldsetLegend);
  },
  'brutalist-fieldset-description': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/fieldset');
    registerExactPrototype('brutalist-fieldset-description', module.fieldsetDescription);
  },
  'brutalist-form-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/form');
    registerExactPrototype('brutalist-form-root', module.formRoot);
  },
  'brutalist-form-field': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/form');
    registerExactPrototype('brutalist-form-field', module.formField);
  },
  'brutalist-form-submit': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/form');
    registerExactPrototype('brutalist-form-submit', module.formSubmit);
  },
  'brutalist-form-reset': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/form');
    registerExactPrototype('brutalist-form-reset', module.formReset);
  },
  'brutalist-checkbox-group-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/checkbox-group');
    registerExactPrototype('brutalist-checkbox-group-root', module.checkboxGroupRoot);
  },
  'brutalist-checkbox-group-item': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/checkbox-group');
    registerExactPrototype('brutalist-checkbox-group-item', module.checkboxGroupItem);
  },
  'brutalist-checkbox-group-all': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/checkbox-group');
    registerExactPrototype('brutalist-checkbox-group-all', module.checkboxGroupAll);
  },
  'brutalist-slider-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-root', module.sliderRoot);
  },
  'brutalist-slider-label': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-label', module.sliderLabel);
  },
  'brutalist-slider-track': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-track', module.sliderTrack);
  },
  'brutalist-slider-indicator': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-indicator', module.sliderIndicator);
  },
  'brutalist-slider-thumb': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-thumb', module.sliderThumb);
  },
  'brutalist-slider-value': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-value', module.sliderValue);
  },
  'brutalist-slider-field-thumb': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/slider');
    registerExactPrototype('brutalist-slider-field-thumb', module.sliderFieldThumb);
  },
  'brutalist-number-field-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/number-field');
    registerExactPrototype('brutalist-number-field-root', module.numberFieldRoot);
  },
  'brutalist-number-field-label': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/number-field');
    registerExactPrototype('brutalist-number-field-label', module.numberFieldLabel);
  },
  'brutalist-number-field-input': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/number-field');
    registerExactPrototype('brutalist-number-field-input', module.numberFieldInput);
  },
  'brutalist-number-field-increment': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/number-field');
    registerExactPrototype('brutalist-number-field-increment', module.numberFieldIncrement);
  },
  'brutalist-number-field-decrement': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/number-field');
    registerExactPrototype('brutalist-number-field-decrement', module.numberFieldDecrement);
  },
  'brutalist-number-field-control': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/number-field');
    registerExactPrototype('brutalist-number-field-control', module.numberFieldControl);
  },
  'brutalist-input-otp-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/input-otp');
    registerExactPrototype('brutalist-input-otp-root', module.inputOtpRoot);
  },
  'brutalist-input-otp-input': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/input-otp');
    registerExactPrototype('brutalist-input-otp-input', module.inputOtpInput);
  },
  'brutalist-input-otp-slot': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/input-otp');
    registerExactPrototype('brutalist-input-otp-slot', module.inputOtpSlot);
  },
  'brutalist-input-otp-separator': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/input-otp');
    registerExactPrototype('brutalist-input-otp-separator', module.inputOtpSeparator);
  },
  'brutalist-input-otp-control': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/input-otp');
    registerExactPrototype('brutalist-input-otp-control', module.inputOtpControl);
  },
  'duostrap-progress-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/progress');
    registerExactPrototype('duostrap-progress-root', module.progressRoot);
  },
  'duostrap-progress-label': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/progress');
    registerExactPrototype('duostrap-progress-label', module.progressLabel);
  },
  'duostrap-progress-track': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/progress');
    registerExactPrototype('duostrap-progress-track', module.progressTrack);
  },
  'duostrap-progress-indicator': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/progress');
    registerExactPrototype('duostrap-progress-indicator', module.progressIndicator);
  },
  'duostrap-progress-value': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/progress');
    registerExactPrototype('duostrap-progress-value', module.progressValue);
  },
  'duostrap-meter-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/meter');
    registerExactPrototype('duostrap-meter-root', module.meterRoot);
  },
  'duostrap-meter-label': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/meter');
    registerExactPrototype('duostrap-meter-label', module.meterLabel);
  },
  'duostrap-meter-track': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/meter');
    registerExactPrototype('duostrap-meter-track', module.meterTrack);
  },
  'duostrap-meter-indicator': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/meter');
    registerExactPrototype('duostrap-meter-indicator', module.meterIndicator);
  },
  'duostrap-meter-value': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/meter');
    registerExactPrototype('duostrap-meter-value', module.meterValue);
  },
  'duostrap-fieldset-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/fieldset');
    registerExactPrototype('duostrap-fieldset-root', module.fieldsetRoot);
  },
  'duostrap-fieldset-legend': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/fieldset');
    registerExactPrototype('duostrap-fieldset-legend', module.fieldsetLegend);
  },
  'duostrap-fieldset-description': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/fieldset');
    registerExactPrototype('duostrap-fieldset-description', module.fieldsetDescription);
  },
  'duostrap-form-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/form');
    registerExactPrototype('duostrap-form-root', module.formRoot);
  },
  'duostrap-form-field': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/form');
    registerExactPrototype('duostrap-form-field', module.formField);
  },
  'duostrap-form-submit': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/form');
    registerExactPrototype('duostrap-form-submit', module.formSubmit);
  },
  'duostrap-form-reset': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/form');
    registerExactPrototype('duostrap-form-reset', module.formReset);
  },
  'duostrap-checkbox-group-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/checkbox-group');
    registerExactPrototype('duostrap-checkbox-group-root', module.checkboxGroupRoot);
  },
  'duostrap-checkbox-group-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/checkbox-group');
    registerExactPrototype('duostrap-checkbox-group-item', module.checkboxGroupItem);
  },
  'duostrap-checkbox-group-all': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/checkbox-group');
    registerExactPrototype('duostrap-checkbox-group-all', module.checkboxGroupAll);
  },
  'duostrap-slider-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-root', module.sliderRoot);
  },
  'duostrap-slider-label': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-label', module.sliderLabel);
  },
  'duostrap-slider-track': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-track', module.sliderTrack);
  },
  'duostrap-slider-indicator': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-indicator', module.sliderIndicator);
  },
  'duostrap-slider-thumb': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-thumb', module.sliderThumb);
  },
  'duostrap-slider-value': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-value', module.sliderValue);
  },
  'duostrap-slider-field-thumb': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/slider');
    registerExactPrototype('duostrap-slider-field-thumb', module.sliderFieldThumb);
  },
  'duostrap-number-field-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/number-field');
    registerExactPrototype('duostrap-number-field-root', module.numberFieldRoot);
  },
  'duostrap-number-field-label': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/number-field');
    registerExactPrototype('duostrap-number-field-label', module.numberFieldLabel);
  },
  'duostrap-number-field-input': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/number-field');
    registerExactPrototype('duostrap-number-field-input', module.numberFieldInput);
  },
  'duostrap-number-field-increment': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/number-field');
    registerExactPrototype('duostrap-number-field-increment', module.numberFieldIncrement);
  },
  'duostrap-number-field-decrement': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/number-field');
    registerExactPrototype('duostrap-number-field-decrement', module.numberFieldDecrement);
  },
  'duostrap-number-field-control': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/number-field');
    registerExactPrototype('duostrap-number-field-control', module.numberFieldControl);
  },
  'duostrap-input-otp-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/input-otp');
    registerExactPrototype('duostrap-input-otp-root', module.inputOtpRoot);
  },
  'duostrap-input-otp-input': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/input-otp');
    registerExactPrototype('duostrap-input-otp-input', module.inputOtpInput);
  },
  'duostrap-input-otp-slot': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/input-otp');
    registerExactPrototype('duostrap-input-otp-slot', module.inputOtpSlot);
  },
  'duostrap-input-otp-separator': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/input-otp');
    registerExactPrototype('duostrap-input-otp-separator', module.inputOtpSeparator);
  },
  'duostrap-input-otp-control': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/input-otp');
    registerExactPrototype('duostrap-input-otp-control', module.inputOtpControl);
  },
  'liquid-glass-progress-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/progress');
    registerExactPrototype('liquid-glass-progress-root', module.progressRoot);
  },
  'liquid-glass-progress-label': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/progress');
    registerExactPrototype('liquid-glass-progress-label', module.progressLabel);
  },
  'liquid-glass-progress-track': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/progress');
    registerExactPrototype('liquid-glass-progress-track', module.progressTrack);
  },
  'liquid-glass-progress-indicator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/progress');
    registerExactPrototype('liquid-glass-progress-indicator', module.progressIndicator);
  },
  'liquid-glass-progress-value': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/progress');
    registerExactPrototype('liquid-glass-progress-value', module.progressValue);
  },
  'liquid-glass-meter-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/meter');
    registerExactPrototype('liquid-glass-meter-root', module.meterRoot);
  },
  'liquid-glass-meter-label': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/meter');
    registerExactPrototype('liquid-glass-meter-label', module.meterLabel);
  },
  'liquid-glass-meter-track': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/meter');
    registerExactPrototype('liquid-glass-meter-track', module.meterTrack);
  },
  'liquid-glass-meter-indicator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/meter');
    registerExactPrototype('liquid-glass-meter-indicator', module.meterIndicator);
  },
  'liquid-glass-meter-value': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/meter');
    registerExactPrototype('liquid-glass-meter-value', module.meterValue);
  },
  'liquid-glass-fieldset-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/fieldset');
    registerExactPrototype('liquid-glass-fieldset-root', module.fieldsetRoot);
  },
  'liquid-glass-fieldset-legend': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/fieldset');
    registerExactPrototype('liquid-glass-fieldset-legend', module.fieldsetLegend);
  },
  'liquid-glass-fieldset-description': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/fieldset');
    registerExactPrototype('liquid-glass-fieldset-description', module.fieldsetDescription);
  },
  'liquid-glass-form-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/form');
    registerExactPrototype('liquid-glass-form-root', module.formRoot);
  },
  'liquid-glass-form-field': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/form');
    registerExactPrototype('liquid-glass-form-field', module.formField);
  },
  'liquid-glass-form-submit': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/form');
    registerExactPrototype('liquid-glass-form-submit', module.formSubmit);
  },
  'liquid-glass-form-reset': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/form');
    registerExactPrototype('liquid-glass-form-reset', module.formReset);
  },
  'liquid-glass-checkbox-group-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/checkbox-group');
    registerExactPrototype('liquid-glass-checkbox-group-root', module.checkboxGroupRoot);
  },
  'liquid-glass-checkbox-group-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/checkbox-group');
    registerExactPrototype('liquid-glass-checkbox-group-item', module.checkboxGroupItem);
  },
  'liquid-glass-checkbox-group-all': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/checkbox-group');
    registerExactPrototype('liquid-glass-checkbox-group-all', module.checkboxGroupAll);
  },
  'liquid-glass-slider-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-root', module.sliderRoot);
  },
  'liquid-glass-slider-label': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-label', module.sliderLabel);
  },
  'liquid-glass-slider-track': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-track', module.sliderTrack);
  },
  'liquid-glass-slider-indicator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-indicator', module.sliderIndicator);
  },
  'liquid-glass-slider-thumb': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-thumb', module.sliderThumb);
  },
  'liquid-glass-slider-value': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-value', module.sliderValue);
  },
  'liquid-glass-slider-field-thumb': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/slider');
    registerExactPrototype('liquid-glass-slider-field-thumb', module.sliderFieldThumb);
  },
  'liquid-glass-number-field-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/number-field');
    registerExactPrototype('liquid-glass-number-field-root', module.numberFieldRoot);
  },
  'liquid-glass-number-field-label': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/number-field');
    registerExactPrototype('liquid-glass-number-field-label', module.numberFieldLabel);
  },
  'liquid-glass-number-field-input': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/number-field');
    registerExactPrototype('liquid-glass-number-field-input', module.numberFieldInput);
  },
  'liquid-glass-number-field-increment': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/number-field');
    registerExactPrototype('liquid-glass-number-field-increment', module.numberFieldIncrement);
  },
  'liquid-glass-number-field-decrement': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/number-field');
    registerExactPrototype('liquid-glass-number-field-decrement', module.numberFieldDecrement);
  },
  'liquid-glass-number-field-control': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/number-field');
    registerExactPrototype('liquid-glass-number-field-control', module.numberFieldControl);
  },
  'liquid-glass-input-otp-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/input-otp');
    registerExactPrototype('liquid-glass-input-otp-root', module.inputOtpRoot);
  },
  'liquid-glass-input-otp-input': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/input-otp');
    registerExactPrototype('liquid-glass-input-otp-input', module.inputOtpInput);
  },
  'liquid-glass-input-otp-slot': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/input-otp');
    registerExactPrototype('liquid-glass-input-otp-slot', module.inputOtpSlot);
  },
  'liquid-glass-input-otp-separator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/input-otp');
    registerExactPrototype('liquid-glass-input-otp-separator', module.inputOtpSeparator);
  },
  'liquid-glass-input-otp-control': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/input-otp');
    registerExactPrototype('liquid-glass-input-otp-control', module.inputOtpControl);
  },
  'base-calendar-root': async () => {
    const module = await import('@proto.ui/prototypes-base/calendar');
    registerExactPrototype('base-calendar-root', module.calendarRoot);
  },
  'base-calendar-grid': async () => {
    const module = await import('@proto.ui/prototypes-base/calendar');
    registerExactPrototype('base-calendar-grid', module.calendarGrid);
  },
  'base-calendar-row': async () => {
    const module = await import('@proto.ui/prototypes-base/calendar');
    registerExactPrototype('base-calendar-row', module.calendarRow);
  },
  'base-calendar-day': async () => {
    const module = await import('@proto.ui/prototypes-base/calendar');
    registerExactPrototype('base-calendar-day', module.calendarDay);
  },
  'base-calendar-heading': async () => {
    const module = await import('@proto.ui/prototypes-base/calendar');
    registerExactPrototype('base-calendar-heading', module.calendarHeading);
  },
  'base-calendar-previous': async () => {
    const module = await import('@proto.ui/prototypes-base/calendar');
    registerExactPrototype('base-calendar-previous', module.calendarPrevious);
  },
  'base-calendar-next': async () => {
    const module = await import('@proto.ui/prototypes-base/calendar');
    registerExactPrototype('base-calendar-next', module.calendarNext);
  },
  'shadcn-calendar-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/calendar');
    registerExactPrototype('shadcn-calendar-root', module.calendarRoot);
  },
  'shadcn-calendar-grid': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/calendar');
    registerExactPrototype('shadcn-calendar-grid', module.calendarGrid);
  },
  'shadcn-calendar-row': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/calendar');
    registerExactPrototype('shadcn-calendar-row', module.calendarRow);
  },
  'shadcn-calendar-day': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/calendar');
    registerExactPrototype('shadcn-calendar-day', module.calendarDay);
  },
  'shadcn-calendar-heading': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/calendar');
    registerExactPrototype('shadcn-calendar-heading', module.calendarHeading);
  },
  'shadcn-calendar-previous': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/calendar');
    registerExactPrototype('shadcn-calendar-previous', module.calendarPrevious);
  },
  'shadcn-calendar-next': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/calendar');
    registerExactPrototype('shadcn-calendar-next', module.calendarNext);
  },
  'brutalist-calendar-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/calendar');
    registerExactPrototype('brutalist-calendar-root', module.calendarRoot);
  },
  'brutalist-calendar-grid': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/calendar');
    registerExactPrototype('brutalist-calendar-grid', module.calendarGrid);
  },
  'brutalist-calendar-row': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/calendar');
    registerExactPrototype('brutalist-calendar-row', module.calendarRow);
  },
  'brutalist-calendar-day': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/calendar');
    registerExactPrototype('brutalist-calendar-day', module.calendarDay);
  },
  'brutalist-calendar-heading': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/calendar');
    registerExactPrototype('brutalist-calendar-heading', module.calendarHeading);
  },
  'brutalist-calendar-previous': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/calendar');
    registerExactPrototype('brutalist-calendar-previous', module.calendarPrevious);
  },
  'brutalist-calendar-next': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/calendar');
    registerExactPrototype('brutalist-calendar-next', module.calendarNext);
  },
  'duostrap-calendar-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/calendar');
    registerExactPrototype('duostrap-calendar-root', module.calendarRoot);
  },
  'duostrap-calendar-grid': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/calendar');
    registerExactPrototype('duostrap-calendar-grid', module.calendarGrid);
  },
  'duostrap-calendar-row': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/calendar');
    registerExactPrototype('duostrap-calendar-row', module.calendarRow);
  },
  'duostrap-calendar-day': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/calendar');
    registerExactPrototype('duostrap-calendar-day', module.calendarDay);
  },
  'duostrap-calendar-heading': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/calendar');
    registerExactPrototype('duostrap-calendar-heading', module.calendarHeading);
  },
  'duostrap-calendar-previous': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/calendar');
    registerExactPrototype('duostrap-calendar-previous', module.calendarPrevious);
  },
  'duostrap-calendar-next': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/calendar');
    registerExactPrototype('duostrap-calendar-next', module.calendarNext);
  },
  'liquid-glass-calendar-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/calendar');
    registerExactPrototype('liquid-glass-calendar-root', module.calendarRoot);
  },
  'liquid-glass-calendar-grid': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/calendar');
    registerExactPrototype('liquid-glass-calendar-grid', module.calendarGrid);
  },
  'liquid-glass-calendar-row': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/calendar');
    registerExactPrototype('liquid-glass-calendar-row', module.calendarRow);
  },
  'liquid-glass-calendar-day': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/calendar');
    registerExactPrototype('liquid-glass-calendar-day', module.calendarDay);
  },
  'liquid-glass-calendar-heading': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/calendar');
    registerExactPrototype('liquid-glass-calendar-heading', module.calendarHeading);
  },
  'liquid-glass-calendar-previous': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/calendar');
    registerExactPrototype('liquid-glass-calendar-previous', module.calendarPrevious);
  },
  'liquid-glass-calendar-next': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/calendar');
    registerExactPrototype('liquid-glass-calendar-next', module.calendarNext);
  },
  'base-tree-root': async () => {
    const module = await import('@proto.ui/prototypes-base/tree');
    registerExactPrototype('base-tree-root', module.treeRoot);
  },
  'base-tree-item': async () => {
    const module = await import('@proto.ui/prototypes-base/tree');
    registerExactPrototype('base-tree-item', module.treeItem);
  },
  'base-tree-group': async () => {
    const module = await import('@proto.ui/prototypes-base/tree');
    registerExactPrototype('base-tree-group', module.treeGroup);
  },
  'base-tree-toggle': async () => {
    const module = await import('@proto.ui/prototypes-base/tree');
    registerExactPrototype('base-tree-toggle', module.treeToggle);
  },
  'base-message-scroller-root': async () => {
    const module = await import('@proto.ui/prototypes-base/message-scroller');
    registerExactPrototype('base-message-scroller-root', module.messageScrollerRoot);
  },
  'base-message-scroller-viewport': async () => {
    const module = await import('@proto.ui/prototypes-base/message-scroller');
    registerExactPrototype('base-message-scroller-viewport', module.messageScrollerViewport);
  },
  'base-message-scroller-jump': async () => {
    const module = await import('@proto.ui/prototypes-base/message-scroller');
    registerExactPrototype('base-message-scroller-jump', module.messageScrollerJump);
  },
  'shadcn-tree-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/tree');
    registerExactPrototype('shadcn-tree-root', module.treeRoot);
  },
  'shadcn-tree-item': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/tree');
    registerExactPrototype('shadcn-tree-item', module.treeItem);
  },
  'shadcn-tree-group': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/tree');
    registerExactPrototype('shadcn-tree-group', module.treeGroup);
  },
  'shadcn-tree-toggle': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/tree');
    registerExactPrototype('shadcn-tree-toggle', module.treeToggle);
  },
  'shadcn-message-scroller-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/message-scroller');
    registerExactPrototype('shadcn-message-scroller-root', module.messageScrollerRoot);
  },
  'shadcn-message-scroller-viewport': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/message-scroller');
    registerExactPrototype('shadcn-message-scroller-viewport', module.messageScrollerViewport);
  },
  'shadcn-message-scroller-jump': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/message-scroller');
    registerExactPrototype('shadcn-message-scroller-jump', module.messageScrollerJump);
  },
  'brutalist-tree-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/tree');
    registerExactPrototype('brutalist-tree-root', module.treeRoot);
  },
  'brutalist-tree-item': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/tree');
    registerExactPrototype('brutalist-tree-item', module.treeItem);
  },
  'brutalist-tree-group': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/tree');
    registerExactPrototype('brutalist-tree-group', module.treeGroup);
  },
  'brutalist-tree-toggle': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/tree');
    registerExactPrototype('brutalist-tree-toggle', module.treeToggle);
  },
  'brutalist-message-scroller-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/message-scroller');
    registerExactPrototype('brutalist-message-scroller-root', module.messageScrollerRoot);
  },
  'brutalist-message-scroller-viewport': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/message-scroller');
    registerExactPrototype('brutalist-message-scroller-viewport', module.messageScrollerViewport);
  },
  'brutalist-message-scroller-jump': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/message-scroller');
    registerExactPrototype('brutalist-message-scroller-jump', module.messageScrollerJump);
  },
  'duostrap-tree-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/tree');
    registerExactPrototype('duostrap-tree-root', module.treeRoot);
  },
  'duostrap-tree-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/tree');
    registerExactPrototype('duostrap-tree-item', module.treeItem);
  },
  'duostrap-tree-group': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/tree');
    registerExactPrototype('duostrap-tree-group', module.treeGroup);
  },
  'duostrap-tree-toggle': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/tree');
    registerExactPrototype('duostrap-tree-toggle', module.treeToggle);
  },
  'duostrap-message-scroller-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/message-scroller');
    registerExactPrototype('duostrap-message-scroller-root', module.messageScrollerRoot);
  },
  'duostrap-message-scroller-viewport': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/message-scroller');
    registerExactPrototype(
      'duostrap-message-scroller-viewport',
      module.messageScrollerViewport
    );
  },
  'duostrap-message-scroller-jump': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/message-scroller');
    registerExactPrototype('duostrap-message-scroller-jump', module.messageScrollerJump);
  },
  'liquid-glass-tree-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/tree');
    registerExactPrototype('liquid-glass-tree-root', module.treeRoot);
  },
  'liquid-glass-tree-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/tree');
    registerExactPrototype('liquid-glass-tree-item', module.treeItem);
  },
  'liquid-glass-tree-group': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/tree');
    registerExactPrototype('liquid-glass-tree-group', module.treeGroup);
  },
  'liquid-glass-tree-toggle': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/tree');
    registerExactPrototype('liquid-glass-tree-toggle', module.treeToggle);
  },
  'liquid-glass-message-scroller-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/message-scroller');
    registerExactPrototype('liquid-glass-message-scroller-root', module.messageScrollerRoot);
  },
  'liquid-glass-message-scroller-viewport': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/message-scroller');
    registerExactPrototype(
      'liquid-glass-message-scroller-viewport',
      module.messageScrollerViewport
    );
  },
  'liquid-glass-message-scroller-jump': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/message-scroller');
    registerExactPrototype('liquid-glass-message-scroller-jump', module.messageScrollerJump);
  },
  'base-resizable-root': async () => {
    const module = await import('@proto.ui/prototypes-base/resizable');
    registerExactPrototype('base-resizable-root', module.resizableRoot);
  },
  'base-resizable-panel': async () => {
    const module = await import('@proto.ui/prototypes-base/resizable');
    registerExactPrototype('base-resizable-panel', module.resizablePanel);
  },
  'base-resizable-handle': async () => {
    const module = await import('@proto.ui/prototypes-base/resizable');
    registerExactPrototype('base-resizable-handle', module.resizableHandle);
  },
  'base-carousel-root': async () => {
    const module = await import('@proto.ui/prototypes-base/carousel');
    registerExactPrototype('base-carousel-root', module.carouselRoot);
  },
  'base-carousel-viewport': async () => {
    const module = await import('@proto.ui/prototypes-base/carousel');
    registerExactPrototype('base-carousel-viewport', module.carouselViewport);
  },
  'base-carousel-slide': async () => {
    const module = await import('@proto.ui/prototypes-base/carousel');
    registerExactPrototype('base-carousel-slide', module.carouselSlide);
  },
  'base-carousel-previous': async () => {
    const module = await import('@proto.ui/prototypes-base/carousel');
    registerExactPrototype('base-carousel-previous', module.carouselPrevious);
  },
  'base-carousel-next': async () => {
    const module = await import('@proto.ui/prototypes-base/carousel');
    registerExactPrototype('base-carousel-next', module.carouselNext);
  },
  'base-virtual-list-root': async () => {
    const module = await import('@proto.ui/prototypes-base/virtual-list');
    registerExactPrototype('base-virtual-list-root', module.virtualListRoot);
  },
  'base-virtual-list-viewport': async () => {
    const module = await import('@proto.ui/prototypes-base/virtual-list');
    registerExactPrototype('base-virtual-list-viewport', module.virtualListViewport);
  },
  'base-virtual-list-content': async () => {
    const module = await import('@proto.ui/prototypes-base/virtual-list');
    registerExactPrototype('base-virtual-list-content', module.virtualListContent);
  },
  'base-date-picker-root': async () => {
    const module = await import('@proto.ui/prototypes-base/date-picker');
    registerExactPrototype('base-date-picker-root', module.datePickerRoot);
  },
  'base-date-picker-trigger': async () => {
    const module = await import('@proto.ui/prototypes-base/date-picker');
    registerExactPrototype('base-date-picker-trigger', module.datePickerTrigger);
  },
  'base-date-picker-content': async () => {
    const module = await import('@proto.ui/prototypes-base/date-picker');
    registerExactPrototype('base-date-picker-content', module.datePickerContent);
  },
  'base-date-picker-day': async () => {
    const module = await import('@proto.ui/prototypes-base/date-picker');
    registerExactPrototype('base-date-picker-day', module.datePickerDay);
  },
  'base-date-picker-value': async () => {
    const module = await import('@proto.ui/prototypes-base/date-picker');
    registerExactPrototype('base-date-picker-value', module.datePickerValue);
  },
  'base-data-table-root': async () => {
    const module = await import('@proto.ui/prototypes-base/data-table');
    registerExactPrototype('base-data-table-root', module.dataTableRoot);
  },
  'base-data-table-row': async () => {
    const module = await import('@proto.ui/prototypes-base/data-table');
    registerExactPrototype('base-data-table-row', module.dataTableRow);
  },
  'base-data-table-header-row': async () => {
    const module = await import('@proto.ui/prototypes-base/data-table');
    registerExactPrototype('base-data-table-header-row', module.dataTableHeaderRow);
  },
  'base-data-table-cell': async () => {
    const module = await import('@proto.ui/prototypes-base/data-table');
    registerExactPrototype('base-data-table-cell', module.dataTableCell);
  },
  'base-data-table-header': async () => {
    const module = await import('@proto.ui/prototypes-base/data-table');
    registerExactPrototype('base-data-table-header', module.dataTableHeader);
  },
  'base-data-table-caption': async () => {
    const module = await import('@proto.ui/prototypes-base/data-table');
    registerExactPrototype('base-data-table-caption', module.dataTableCaption);
  },
  'base-data-table-previous': async () => {
    const module = await import('@proto.ui/prototypes-base/data-table');
    registerExactPrototype('base-data-table-previous', module.dataTablePrevious);
  },
  'base-data-table-next': async () => {
    const module = await import('@proto.ui/prototypes-base/data-table');
    registerExactPrototype('base-data-table-next', module.dataTableNext);
  },
  'shadcn-resizable-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/resizable');
    registerExactPrototype('shadcn-resizable-root', module.resizableRoot);
  },
  'shadcn-resizable-panel': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/resizable');
    registerExactPrototype('shadcn-resizable-panel', module.resizablePanel);
  },
  'shadcn-resizable-handle': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/resizable');
    registerExactPrototype('shadcn-resizable-handle', module.resizableHandle);
  },
  'shadcn-carousel-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/carousel');
    registerExactPrototype('shadcn-carousel-root', module.carouselRoot);
  },
  'shadcn-carousel-viewport': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/carousel');
    registerExactPrototype('shadcn-carousel-viewport', module.carouselViewport);
  },
  'shadcn-carousel-slide': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/carousel');
    registerExactPrototype('shadcn-carousel-slide', module.carouselSlide);
  },
  'shadcn-carousel-previous': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/carousel');
    registerExactPrototype('shadcn-carousel-previous', module.carouselPrevious);
  },
  'shadcn-carousel-next': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/carousel');
    registerExactPrototype('shadcn-carousel-next', module.carouselNext);
  },
  'shadcn-virtual-list-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/virtual-list');
    registerExactPrototype('shadcn-virtual-list-root', module.virtualListRoot);
  },
  'shadcn-virtual-list-viewport': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/virtual-list');
    registerExactPrototype('shadcn-virtual-list-viewport', module.virtualListViewport);
  },
  'shadcn-virtual-list-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/virtual-list');
    registerExactPrototype('shadcn-virtual-list-content', module.virtualListContent);
  },
  'shadcn-date-picker-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/date-picker');
    registerExactPrototype('shadcn-date-picker-root', module.datePickerRoot);
  },
  'shadcn-date-picker-trigger': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/date-picker');
    registerExactPrototype('shadcn-date-picker-trigger', module.datePickerTrigger);
  },
  'shadcn-date-picker-content': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/date-picker');
    registerExactPrototype('shadcn-date-picker-content', module.datePickerContent);
  },
  'shadcn-date-picker-day': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/date-picker');
    registerExactPrototype('shadcn-date-picker-day', module.datePickerDay);
  },
  'shadcn-date-picker-value': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/date-picker');
    registerExactPrototype('shadcn-date-picker-value', module.datePickerValue);
  },
  'shadcn-data-table-root': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/data-table');
    registerExactPrototype('shadcn-data-table-root', module.dataTableRoot);
  },
  'shadcn-data-table-row': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/data-table');
    registerExactPrototype('shadcn-data-table-row', module.dataTableRow);
  },
  'shadcn-data-table-header-row': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/data-table');
    registerExactPrototype('shadcn-data-table-header-row', module.dataTableHeaderRow);
  },
  'shadcn-data-table-cell': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/data-table');
    registerExactPrototype('shadcn-data-table-cell', module.dataTableCell);
  },
  'shadcn-data-table-header': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/data-table');
    registerExactPrototype('shadcn-data-table-header', module.dataTableHeader);
  },
  'shadcn-data-table-caption': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/data-table');
    registerExactPrototype('shadcn-data-table-caption', module.dataTableCaption);
  },
  'shadcn-data-table-previous': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/data-table');
    registerExactPrototype('shadcn-data-table-previous', module.dataTablePrevious);
  },
  'shadcn-data-table-next': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/data-table');
    registerExactPrototype('shadcn-data-table-next', module.dataTableNext);
  },
  'brutalist-resizable-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/resizable');
    registerExactPrototype('brutalist-resizable-root', module.resizableRoot);
  },
  'brutalist-resizable-panel': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/resizable');
    registerExactPrototype('brutalist-resizable-panel', module.resizablePanel);
  },
  'brutalist-resizable-handle': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/resizable');
    registerExactPrototype('brutalist-resizable-handle', module.resizableHandle);
  },
  'brutalist-carousel-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/carousel');
    registerExactPrototype('brutalist-carousel-root', module.carouselRoot);
  },
  'brutalist-carousel-viewport': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/carousel');
    registerExactPrototype('brutalist-carousel-viewport', module.carouselViewport);
  },
  'brutalist-carousel-slide': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/carousel');
    registerExactPrototype('brutalist-carousel-slide', module.carouselSlide);
  },
  'brutalist-carousel-previous': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/carousel');
    registerExactPrototype('brutalist-carousel-previous', module.carouselPrevious);
  },
  'brutalist-carousel-next': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/carousel');
    registerExactPrototype('brutalist-carousel-next', module.carouselNext);
  },
  'brutalist-virtual-list-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/virtual-list');
    registerExactPrototype('brutalist-virtual-list-root', module.virtualListRoot);
  },
  'brutalist-virtual-list-viewport': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/virtual-list');
    registerExactPrototype('brutalist-virtual-list-viewport', module.virtualListViewport);
  },
  'brutalist-virtual-list-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/virtual-list');
    registerExactPrototype('brutalist-virtual-list-content', module.virtualListContent);
  },
  'brutalist-date-picker-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/date-picker');
    registerExactPrototype('brutalist-date-picker-root', module.datePickerRoot);
  },
  'brutalist-date-picker-trigger': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/date-picker');
    registerExactPrototype('brutalist-date-picker-trigger', module.datePickerTrigger);
  },
  'brutalist-date-picker-content': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/date-picker');
    registerExactPrototype('brutalist-date-picker-content', module.datePickerContent);
  },
  'brutalist-date-picker-day': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/date-picker');
    registerExactPrototype('brutalist-date-picker-day', module.datePickerDay);
  },
  'brutalist-date-picker-value': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/date-picker');
    registerExactPrototype('brutalist-date-picker-value', module.datePickerValue);
  },
  'brutalist-data-table-root': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/data-table');
    registerExactPrototype('brutalist-data-table-root', module.dataTableRoot);
  },
  'brutalist-data-table-row': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/data-table');
    registerExactPrototype('brutalist-data-table-row', module.dataTableRow);
  },
  'brutalist-data-table-header-row': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/data-table');
    registerExactPrototype('brutalist-data-table-header-row', module.dataTableHeaderRow);
  },
  'brutalist-data-table-cell': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/data-table');
    registerExactPrototype('brutalist-data-table-cell', module.dataTableCell);
  },
  'brutalist-data-table-header': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/data-table');
    registerExactPrototype('brutalist-data-table-header', module.dataTableHeader);
  },
  'brutalist-data-table-caption': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/data-table');
    registerExactPrototype('brutalist-data-table-caption', module.dataTableCaption);
  },
  'brutalist-data-table-previous': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/data-table');
    registerExactPrototype('brutalist-data-table-previous', module.dataTablePrevious);
  },
  'brutalist-data-table-next': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/data-table');
    registerExactPrototype('brutalist-data-table-next', module.dataTableNext);
  },
  'duostrap-resizable-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/resizable');
    registerExactPrototype('duostrap-resizable-root', module.resizableRoot);
  },
  'duostrap-resizable-panel': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/resizable');
    registerExactPrototype('duostrap-resizable-panel', module.resizablePanel);
  },
  'duostrap-resizable-handle': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/resizable');
    registerExactPrototype('duostrap-resizable-handle', module.resizableHandle);
  },
  'duostrap-carousel-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/carousel');
    registerExactPrototype('duostrap-carousel-root', module.carouselRoot);
  },
  'duostrap-carousel-viewport': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/carousel');
    registerExactPrototype('duostrap-carousel-viewport', module.carouselViewport);
  },
  'duostrap-carousel-slide': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/carousel');
    registerExactPrototype('duostrap-carousel-slide', module.carouselSlide);
  },
  'duostrap-carousel-previous': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/carousel');
    registerExactPrototype('duostrap-carousel-previous', module.carouselPrevious);
  },
  'duostrap-carousel-next': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/carousel');
    registerExactPrototype('duostrap-carousel-next', module.carouselNext);
  },
  'duostrap-virtual-list-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/virtual-list');
    registerExactPrototype('duostrap-virtual-list-root', module.virtualListRoot);
  },
  'duostrap-virtual-list-viewport': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/virtual-list');
    registerExactPrototype('duostrap-virtual-list-viewport', module.virtualListViewport);
  },
  'duostrap-virtual-list-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/virtual-list');
    registerExactPrototype('duostrap-virtual-list-content', module.virtualListContent);
  },
  'duostrap-date-picker-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/date-picker');
    registerExactPrototype('duostrap-date-picker-root', module.datePickerRoot);
  },
  'duostrap-date-picker-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/date-picker');
    registerExactPrototype('duostrap-date-picker-trigger', module.datePickerTrigger);
  },
  'duostrap-date-picker-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/date-picker');
    registerExactPrototype('duostrap-date-picker-content', module.datePickerContent);
  },
  'duostrap-date-picker-day': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/date-picker');
    registerExactPrototype('duostrap-date-picker-day', module.datePickerDay);
  },
  'duostrap-date-picker-value': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/date-picker');
    registerExactPrototype('duostrap-date-picker-value', module.datePickerValue);
  },
  'duostrap-data-table-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/data-table');
    registerExactPrototype('duostrap-data-table-root', module.dataTableRoot);
  },
  'duostrap-data-table-row': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/data-table');
    registerExactPrototype('duostrap-data-table-row', module.dataTableRow);
  },
  'duostrap-data-table-header-row': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/data-table');
    registerExactPrototype('duostrap-data-table-header-row', module.dataTableHeaderRow);
  },
  'duostrap-data-table-cell': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/data-table');
    registerExactPrototype('duostrap-data-table-cell', module.dataTableCell);
  },
  'duostrap-data-table-header': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/data-table');
    registerExactPrototype('duostrap-data-table-header', module.dataTableHeader);
  },
  'duostrap-data-table-caption': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/data-table');
    registerExactPrototype('duostrap-data-table-caption', module.dataTableCaption);
  },
  'duostrap-data-table-previous': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/data-table');
    registerExactPrototype('duostrap-data-table-previous', module.dataTablePrevious);
  },
  'duostrap-data-table-next': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/data-table');
    registerExactPrototype('duostrap-data-table-next', module.dataTableNext);
  },
  'liquid-glass-resizable-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/resizable');
    registerExactPrototype('liquid-glass-resizable-root', module.resizableRoot);
  },
  'liquid-glass-resizable-panel': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/resizable');
    registerExactPrototype('liquid-glass-resizable-panel', module.resizablePanel);
  },
  'liquid-glass-resizable-handle': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/resizable');
    registerExactPrototype('liquid-glass-resizable-handle', module.resizableHandle);
  },
  'liquid-glass-carousel-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/carousel');
    registerExactPrototype('liquid-glass-carousel-root', module.carouselRoot);
  },
  'liquid-glass-carousel-viewport': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/carousel');
    registerExactPrototype('liquid-glass-carousel-viewport', module.carouselViewport);
  },
  'liquid-glass-carousel-slide': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/carousel');
    registerExactPrototype('liquid-glass-carousel-slide', module.carouselSlide);
  },
  'liquid-glass-carousel-previous': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/carousel');
    registerExactPrototype('liquid-glass-carousel-previous', module.carouselPrevious);
  },
  'liquid-glass-carousel-next': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/carousel');
    registerExactPrototype('liquid-glass-carousel-next', module.carouselNext);
  },
  'liquid-glass-virtual-list-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/virtual-list');
    registerExactPrototype('liquid-glass-virtual-list-root', module.virtualListRoot);
  },
  'liquid-glass-virtual-list-viewport': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/virtual-list');
    registerExactPrototype('liquid-glass-virtual-list-viewport', module.virtualListViewport);
  },
  'liquid-glass-virtual-list-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/virtual-list');
    registerExactPrototype('liquid-glass-virtual-list-content', module.virtualListContent);
  },
  'liquid-glass-date-picker-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/date-picker');
    registerExactPrototype('liquid-glass-date-picker-root', module.datePickerRoot);
  },
  'liquid-glass-date-picker-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/date-picker');
    registerExactPrototype('liquid-glass-date-picker-trigger', module.datePickerTrigger);
  },
  'liquid-glass-date-picker-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/date-picker');
    registerExactPrototype('liquid-glass-date-picker-content', module.datePickerContent);
  },
  'liquid-glass-date-picker-day': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/date-picker');
    registerExactPrototype('liquid-glass-date-picker-day', module.datePickerDay);
  },
  'liquid-glass-date-picker-value': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/date-picker');
    registerExactPrototype('liquid-glass-date-picker-value', module.datePickerValue);
  },
  'liquid-glass-data-table-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/data-table');
    registerExactPrototype('liquid-glass-data-table-root', module.dataTableRoot);
  },
  'liquid-glass-data-table-row': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/data-table');
    registerExactPrototype('liquid-glass-data-table-row', module.dataTableRow);
  },
  'liquid-glass-data-table-header-row': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/data-table');
    registerExactPrototype('liquid-glass-data-table-header-row', module.dataTableHeaderRow);
  },
  'liquid-glass-data-table-cell': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/data-table');
    registerExactPrototype('liquid-glass-data-table-cell', module.dataTableCell);
  },
  'liquid-glass-data-table-header': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/data-table');
    registerExactPrototype('liquid-glass-data-table-header', module.dataTableHeader);
  },
  'liquid-glass-data-table-caption': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/data-table');
    registerExactPrototype('liquid-glass-data-table-caption', module.dataTableCaption);
  },
  'liquid-glass-data-table-previous': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/data-table');
    registerExactPrototype('liquid-glass-data-table-previous', module.dataTablePrevious);
  },
  'liquid-glass-data-table-next': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/data-table');
    registerExactPrototype('liquid-glass-data-table-next', module.dataTableNext);
  },
  'base-dropdown-group': async () => {
    const module = await import('@proto.ui/prototypes-base/dropdown');
    registerExactPrototype('base-dropdown-group', module.dropdownGroup);
  },
  'base-dropdown-label': async () => {
    const module = await import('@proto.ui/prototypes-base/dropdown');
    registerExactPrototype('base-dropdown-label', module.dropdownLabel);
  },
  'base-dropdown-separator': async () => {
    const module = await import('@proto.ui/prototypes-base/dropdown');
    registerExactPrototype('base-dropdown-separator', module.dropdownSeparator);
  },
  'base-dropdown-shortcut': async () => {
    const module = await import('@proto.ui/prototypes-base/dropdown');
    registerExactPrototype('base-dropdown-shortcut', module.dropdownShortcut);
  },
  'shadcn-dropdown-group': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/dropdown');
    registerExactPrototype('shadcn-dropdown-group', module.dropdownGroup);
  },
  'shadcn-dropdown-label': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/dropdown');
    registerExactPrototype('shadcn-dropdown-label', module.dropdownLabel);
  },
  'shadcn-dropdown-separator': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/dropdown');
    registerExactPrototype('shadcn-dropdown-separator', module.dropdownSeparator);
  },
  'shadcn-dropdown-shortcut': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/dropdown');
    registerExactPrototype('shadcn-dropdown-shortcut', module.dropdownShortcut);
  },
  'brutalist-dropdown-group': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/dropdown');
    registerExactPrototype('brutalist-dropdown-group', module.dropdownGroup);
  },
  'brutalist-dropdown-label': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/dropdown');
    registerExactPrototype('brutalist-dropdown-label', module.dropdownLabel);
  },
  'brutalist-dropdown-separator': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/dropdown');
    registerExactPrototype('brutalist-dropdown-separator', module.dropdownSeparator);
  },
  'brutalist-dropdown-shortcut': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/dropdown');
    registerExactPrototype('brutalist-dropdown-shortcut', module.dropdownShortcut);
  },
  'duostrap-dropdown-group': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dropdown');
    registerExactPrototype('duostrap-dropdown-group', module.dropdownGroup);
  },
  'duostrap-dropdown-label': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dropdown');
    registerExactPrototype('duostrap-dropdown-label', module.dropdownLabel);
  },
  'duostrap-dropdown-separator': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dropdown');
    registerExactPrototype('duostrap-dropdown-separator', module.dropdownSeparator);
  },
  'duostrap-dropdown-shortcut': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dropdown');
    registerExactPrototype('duostrap-dropdown-shortcut', module.dropdownShortcut);
  },
  'duostrap-dropdown-root': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dropdown');
    registerExactPrototype('duostrap-dropdown-root', module.dropdownRoot);
  },
  'duostrap-dropdown-trigger': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dropdown');
    registerExactPrototype('duostrap-dropdown-trigger', module.dropdownTrigger);
  },
  'duostrap-dropdown-content': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dropdown');
    registerExactPrototype('duostrap-dropdown-content', module.dropdownContent);
  },
  'duostrap-dropdown-item': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/dropdown');
    registerExactPrototype('duostrap-dropdown-item', module.dropdownItem);
  },
  'liquid-glass-dropdown-group': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dropdown');
    registerExactPrototype('liquid-glass-dropdown-group', module.dropdownGroup);
  },
  'liquid-glass-dropdown-label': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dropdown');
    registerExactPrototype('liquid-glass-dropdown-label', module.dropdownLabel);
  },
  'liquid-glass-dropdown-separator': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dropdown');
    registerExactPrototype('liquid-glass-dropdown-separator', module.dropdownSeparator);
  },
  'liquid-glass-dropdown-shortcut': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dropdown');
    registerExactPrototype('liquid-glass-dropdown-shortcut', module.dropdownShortcut);
  },
  'liquid-glass-dropdown-root': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dropdown');
    registerExactPrototype('liquid-glass-dropdown-root', module.dropdownRoot);
  },
  'liquid-glass-dropdown-trigger': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dropdown');
    registerExactPrototype('liquid-glass-dropdown-trigger', module.dropdownTrigger);
  },
  'liquid-glass-dropdown-content': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dropdown');
    registerExactPrototype('liquid-glass-dropdown-content', module.dropdownContent);
  },
  'liquid-glass-dropdown-item': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/dropdown');
    registerExactPrototype('liquid-glass-dropdown-item', module.dropdownItem);
  },
  'base-calendar-caption': async () => {
    const module = await import('@proto.ui/prototypes-base/calendar');
    registerExactPrototype('base-calendar-caption', module.calendarCaption);
  },
  'base-calendar-weekdays': async () => {
    const module = await import('@proto.ui/prototypes-base/calendar');
    registerExactPrototype('base-calendar-weekdays', module.calendarWeekdays);
  },
  'base-calendar-weekday': async () => {
    const module = await import('@proto.ui/prototypes-base/calendar');
    registerExactPrototype('base-calendar-weekday', module.calendarWeekday);
  },
  'shadcn-calendar-caption': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/calendar');
    registerExactPrototype('shadcn-calendar-caption', module.calendarCaption);
  },
  'shadcn-calendar-weekdays': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/calendar');
    registerExactPrototype('shadcn-calendar-weekdays', module.calendarWeekdays);
  },
  'shadcn-calendar-weekday': async () => {
    const module = await import('@proto.ui/prototypes-shadcn/calendar');
    registerExactPrototype('shadcn-calendar-weekday', module.calendarWeekday);
  },
  'brutalist-calendar-caption': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/calendar');
    registerExactPrototype('brutalist-calendar-caption', module.calendarCaption);
  },
  'brutalist-calendar-weekdays': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/calendar');
    registerExactPrototype('brutalist-calendar-weekdays', module.calendarWeekdays);
  },
  'brutalist-calendar-weekday': async () => {
    const module = await import('@proto.ui/prototypes-brutalist/calendar');
    registerExactPrototype('brutalist-calendar-weekday', module.calendarWeekday);
  },
  'duostrap-calendar-caption': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/calendar');
    registerExactPrototype('duostrap-calendar-caption', module.calendarCaption);
  },
  'duostrap-calendar-weekdays': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/calendar');
    registerExactPrototype('duostrap-calendar-weekdays', module.calendarWeekdays);
  },
  'duostrap-calendar-weekday': async () => {
    const module = await import('@proto.ui/prototypes-duostrap/calendar');
    registerExactPrototype('duostrap-calendar-weekday', module.calendarWeekday);
  },
  'liquid-glass-calendar-caption': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/calendar');
    registerExactPrototype('liquid-glass-calendar-caption', module.calendarCaption);
  },
  'liquid-glass-calendar-weekdays': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/calendar');
    registerExactPrototype('liquid-glass-calendar-weekdays', module.calendarWeekdays);
  },
  'liquid-glass-calendar-weekday': async () => {
    const module = await import('@proto.ui/prototypes-liquid-glass/calendar');
    registerExactPrototype('liquid-glass-calendar-weekday', module.calendarWeekday);
  },
};

function registerExactPrototype(id: string, prototype: Prototype<any, any>): void {
  if (prototype.name !== id) throw new Error(`[Finf] source identity mismatch for ${id}`);
  registerPrototype(id, prototype);
}

type CollectionPrefix = 'autocomplete' | 'combobox' | 'command';

type CollectionSuffixes = {
  autocomplete: 'Textarea';
  combobox: 'Chips' | 'Chip' | 'ChipRemove';
  command: never;
};
type CollectionExport<P extends CollectionPrefix> =
  `${P}${'Group' | 'Label' | 'Separator' | CollectionSuffixes[P]}`;

function collectionLoaders<P extends CollectionPrefix>(
  family: string,
  prefix: P,
  load: () => Promise<Record<CollectionExport<P>, Prototype<any, any>>>
): Record<string, () => Promise<void>> {
  const extraParts = {
    autocomplete: { textarea: 'Textarea' },
    combobox: { chips: 'Chips', chip: 'Chip', 'chip-remove': 'ChipRemove' },
    command: {},
  } as const satisfies {
    [K in CollectionPrefix]: Readonly<Record<string, CollectionSuffixes[K]>>;
  };
  const parts = {
    group: 'Group',
    label: 'Label',
    separator: 'Separator',
    ...extraParts[prefix],
  } as const;
  return Object.fromEntries(
    Object.entries(parts).map(([part, suffix]) => {
      const id = `${family}-${prefix}-${part}`;
      const exportName = `${prefix}${suffix}` as CollectionExport<P>;
      return [id, async () => registerExactPrototype(id, (await load())[exportName])];
    })
  );
}
