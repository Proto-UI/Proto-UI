// Each authoring subpath selects one part of its documented family.
const styledPartFamilies = {
  'tabs/root/proto': 'tabs',
  'tabs/list/proto': 'tabs',
  'tabs/trigger/proto': 'tabs',
  'tabs/content/proto': 'tabs',
  'checkbox-group/all/proto': 'checkbox-group',
  'checkbox-group/item/proto': 'checkbox-group',
  'checkbox-group/root/proto': 'checkbox-group',
};

export const publicDocPolicy = {
  locales: ['en', 'zh-cn'],
  navigation: {
    source: 'apps/www/astro.config.mjs',
    fallbacks: [],
  },
  release: {
    versionEntities: 'spec/versions',
    // Current 0.4.0-alpha.0 prerelease train documented across apps/www.
    currentReleaseCandidate: '0.4.0-alpha.0',
    additionalCurrentProjections: ['README.md', 'README.zh-CN.md'],
    archivedRoutes: [],
    pendingMarkers: [
      'stable publication pending',
      'publication is still pending',
      'publication remains pending',
      '稳定版发布仍待完成',
      '稳定版仍待发布',
      '发布仍待完成',
    ],
  },
  scaffolding: {
    markers: ['写作提示', 'Coming soon'],
    exceptions: [],
  },
  libraries: [
    {
      id: 'base',
      packageName: '@proto.ui/prototypes-base',
      detailPrefix: 'ui-libraries/base',
      catalogPrefix: 'P-BASE-',
      familyAliases: { dropdown: 'dropdown-menu' },
      exportClassifications: {
        '.': {
          kind: 'library-root',
          reason: 'The root export aggregates the documented component families.',
        },
        './tools': {
          kind: 'non-component',
          reason: 'Prototype authoring tools are utilities, not a component family.',
        },
        './virtual-list/web': {
          kind: 'non-component',
          reason:
            'attachWebVirtualList owns Web materialization, DOM nodes, spacers and measurements; it is a host helper, not a component family.',
        },
        './menu-primitives/styled': {
          kind: 'non-component',
          reason:
            'Shared styled menu-extension prototype wiring helper for design-language families, not a standalone component family.',
        },
        './button/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Button and asButton used by closed-world compiler consumers; the component family is documented at ./button (P-BASE-BUTTON).',
        },
        './toggle/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Toggle and asToggle used by closed-world compiler consumers; the component family is documented at ./toggle (P-BASE-TOGGLE).',
        },
        './toggle-group/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ToggleGroupRoot and asToggleGroupRoot used by closed-world compiler consumers; the component family is documented at ./toggle-group (P-BASE-TOGGLE-GROUP).',
        },
        './toggle-group/item/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ToggleGroupItem and asToggleGroupItem used by closed-world compiler consumers; the component family is documented at ./toggle-group (P-BASE-TOGGLE-GROUP).',
        },
        './toggle-group/indicator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ToggleGroupIndicator and asToggleGroupIndicator used by closed-world compiler consumers; the component family is documented at ./toggle-group (P-BASE-TOGGLE-GROUP).',
        },
        './surface/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Surface and asSurfaceRoot used by closed-world compiler consumers; the component family is documented at ./surface (P-BASE-SURFACE).',
        },
        './live-region/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base LiveRegion and asLiveRegionRoot used by closed-world compiler consumers; the component family is documented at ./live-region (P-BASE-LIVE-REGION).',
        },
        './text/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Text and asTextRoot used by closed-world compiler consumers; the component family is documented at ./text (P-BASE-TEXT).',
        },
        './label/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Label and asLabelRoot used by closed-world compiler consumers; the component family is documented at ./label (P-BASE-LABEL).',
        },
        './separator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Separator and asSeparatorRoot used by closed-world compiler consumers; the component family is documented at ./separator (P-BASE-SEPARATOR).',
        },
        './image/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Image and asImageRoot used by closed-world compiler consumers; the component family is documented at ./image (P-BASE-IMAGE).',
        },
        './scroll-area/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ScrollAreaRoot and asScrollAreaRoot used by closed-world compiler consumers; the component family is documented at ./scroll-area (P-BASE-SCROLL-AREA).',
        },
        './scroll-area/scrollbar/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ScrollAreaScrollbar and asScrollAreaScrollbar used by closed-world compiler consumers; the component family is documented at ./scroll-area (P-BASE-SCROLL-AREA).',
        },
        './scroll-area/thumb/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ScrollAreaThumb and asScrollAreaThumb used by closed-world compiler consumers; the component family is documented at ./scroll-area (P-BASE-SCROLL-AREA).',
        },
        './scroll-area/viewport/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ScrollAreaViewport and setupScrollAreaViewport used by closed-world compiler consumers; the component family is documented at ./scroll-area (P-BASE-SCROLL-AREA).',
        },
        './async-region/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base AsyncRegionRoot and asAsyncRegionRoot used by closed-world compiler consumers; the component family is documented at ./async-region (P-BASE-ASYNC-REGION).',
        },
        './async-region/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base AsyncRegionRoot and asAsyncRegionRoot used by closed-world compiler consumers; the component family is documented at ./async-region (P-BASE-ASYNC-REGION).',
        },
        './switch/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SwitchRoot and asSwitchRoot used by closed-world compiler consumers; the component family is documented at ./switch (P-BASE-SWITCH).',
        },
        './switch/thumb/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SwitchThumb and asSwitchThumb used by closed-world compiler consumers; the component family is documented at ./switch (P-BASE-SWITCH).',
        },
        './checkbox/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CheckboxRoot and asCheckboxRoot used by closed-world compiler consumers; the component family is documented at ./checkbox.',
        },
        './checkbox/indicator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CheckboxIndicator and asCheckboxIndicator used by closed-world compiler consumers; the component family is documented at ./checkbox (P-BASE-CHECKBOX).',
        },
        './carousel/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CarouselRoot and asCarouselRoot used by closed-world compiler consumers; the component family is documented at ./carousel (P-BASE-CAROUSEL).',
        },
        './carousel/viewport/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CarouselViewport and asCarouselViewport used by closed-world compiler consumers; the component family is documented at ./carousel (P-BASE-CAROUSEL).',
        },
        './carousel/slide/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CarouselSlide and asCarouselSlide used by closed-world compiler consumers; the component family is documented at ./carousel (P-BASE-CAROUSEL).',
        },
        './carousel/previous/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CarouselPrevious and asCarouselPrevious used by closed-world compiler consumers; the component family is documented at ./carousel (P-BASE-CAROUSEL).',
        },
        './carousel/next/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CarouselNext and asCarouselNext used by closed-world compiler consumers; the component family is documented at ./carousel (P-BASE-CAROUSEL).',
        },
        './message-scroller/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base MessageScrollerRoot and asMessageScrollerRoot used by closed-world compiler consumers; the component family is documented at ./message-scroller (P-BASE-MESSAGE-SCROLLER).',
        },
        './message-scroller/viewport/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base MessageScrollerViewport and asMessageScrollerViewport used by closed-world compiler consumers; the component family is documented at ./message-scroller (P-BASE-MESSAGE-SCROLLER).',
        },
        './message-scroller/jump/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base MessageScrollerJump and asMessageScrollerJump used by closed-world compiler consumers; the component family is documented at ./message-scroller (P-BASE-MESSAGE-SCROLLER).',
        },
        './collapsible/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CollapsibleRoot and asCollapsibleRoot used by closed-world compiler consumers; the component family is documented at ./collapsible (P-BASE-COLLAPSIBLE).',
        },
        './collapsible/trigger/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CollapsibleTrigger and asCollapsibleTrigger used by closed-world compiler consumers; the component family is documented at ./collapsible (P-BASE-COLLAPSIBLE).',
        },
        './collapsible/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CollapsibleContent and asCollapsibleContent used by closed-world compiler consumers; the component family is documented at ./collapsible (P-BASE-COLLAPSIBLE).',
        },
        './tabs/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base TabsRoot and asTabsRoot used by closed-world compiler consumers; the component family is documented at ./tabs (P-BASE-TABS).',
        },
        './tabs/list/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base TabsList and asTabsList used by closed-world compiler consumers; the component family is documented at ./tabs (P-BASE-TABS).',
        },
        './tabs/trigger/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base TabsTrigger and asTabsTrigger used by closed-world compiler consumers; the component family is documented at ./tabs (P-BASE-TABS).',
        },
        './tabs/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base TabsContent and asTabsContent used by closed-world compiler consumers; the component family is documented at ./tabs (P-BASE-TABS).',
        },
        './tabs/indicator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base TabsIndicator and asTabsIndicator used by closed-world compiler consumers; the component family is documented at ./tabs (P-BASE-TABS).',
        },
        './input/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base InputRoot and asInputRoot used by closed-world compiler consumers; the component family is documented at ./input.',
        },
        './textarea/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base TextareaRoot and asTextareaRoot used by closed-world compiler consumers; the component family is documented at ./textarea.',
        },
        './fieldset/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base FieldsetRoot and asFieldsetRoot used by closed-world compiler consumers; the component family is documented at ./fieldset.',
        },
        './fieldset/legend/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base FieldsetLegend and asFieldsetLegend used by closed-world compiler consumers; the component family is documented at ./fieldset.',
        },
        './fieldset/description/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base FieldsetDescription and asFieldsetDescription used by closed-world compiler consumers; the component family is documented at ./fieldset.',
        },
        './native-file-input/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base NativeFileInput and asNativeFileInput used by closed-world compiler consumers; the component family is documented at ./native-file-input (P-BASE-NATIVE-FILE-INPUT).',
        },
        './progress/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ProgressRoot and asProgressRoot used by closed-world compiler consumers; the component family is documented at ./progress (P-BASE-PROGRESS).',
        },
        './progress/label/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ProgressLabel and asProgressLabel used by closed-world compiler consumers; the component family is documented at ./progress (P-BASE-PROGRESS).',
        },
        './progress/track/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ProgressTrack and asProgressTrack used by closed-world compiler consumers; the component family is documented at ./progress (P-BASE-PROGRESS).',
        },
        './progress/indicator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ProgressIndicator and asProgressIndicator used by closed-world compiler consumers; the component family is documented at ./progress (P-BASE-PROGRESS).',
        },
        './progress/value/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ProgressValue and asProgressValue used by closed-world compiler consumers; the component family is documented at ./progress (P-BASE-PROGRESS).',
        },
        './resizable/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ResizableRoot and asResizableRoot used by closed-world compiler consumers; the component family is documented at ./resizable (P-BASE-RESIZABLE).',
        },
        './resizable/panel/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ResizablePanel and asResizablePanel used by closed-world compiler consumers; the component family is documented at ./resizable (P-BASE-RESIZABLE).',
        },
        './resizable/handle/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ResizableHandle and asResizableHandle used by closed-world compiler consumers; the component family is documented at ./resizable (P-BASE-RESIZABLE).',
        },
        './slider/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderRoot and asSliderRoot used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER).',
        },
        './slider/track/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderTrack and asSliderTrack used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER).',
        },
        './slider/field-thumb/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderFieldThumb and asSliderFieldThumb used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER).',
        },
        './slider/thumb/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderThumb and asSliderThumb used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER).',
        },
        './slider/label/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderLabel and asSliderLabel used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER).',
        },
        './slider/indicator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderIndicator and asSliderIndicator used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER).',
        },
        './slider/value/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderValue and asSliderValue used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER).',
        },
        './slider/values-root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderValuesRoot and asSliderValuesRoot used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER-VALUES).',
        },
        './slider/values-track/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderValuesTrack and asSliderValuesTrack used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER-VALUES).',
        },
        './slider/values-thumb/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderValuesThumb and asSliderValuesThumb used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER-VALUES).',
        },
        './slider/values-indicator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderValuesIndicator and asSliderValuesIndicator used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER-VALUES).',
        },
        './slider/values-label/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderValuesLabel and asSliderValuesLabel used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER-VALUES).',
        },
        './slider/values-value/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SliderValuesValue and asSliderValuesValue used by closed-world compiler consumers; the component family is documented at ./slider (P-BASE-SLIDER-VALUES).',
        },
        './meter/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base MeterRoot and asMeterRoot used by closed-world compiler consumers; the component family is documented at ./meter (P-BASE-METER).',
        },
        './meter/label/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base MeterLabel and asMeterLabel used by closed-world compiler consumers; the component family is documented at ./meter (P-BASE-METER).',
        },
        './meter/track/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base MeterTrack and asMeterTrack used by closed-world compiler consumers; the component family is documented at ./meter (P-BASE-METER).',
        },
        './meter/indicator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base MeterIndicator and asMeterIndicator used by closed-world compiler consumers; the component family is documented at ./meter (P-BASE-METER).',
        },
        './meter/value/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base MeterValue and asMeterValue used by closed-world compiler consumers; the component family is documented at ./meter (P-BASE-METER).',
        },
        './select/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectContent and asSelectContent used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './select/group/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectGroup and asSelectGroup used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './select/item/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectItem and asSelectItem used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './select/item-text/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectItemText and asSelectItemText used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './select/label/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectLabel and asSelectLabel used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './select/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectRoot and asSelectRoot used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './select/separator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectSeparator and asSelectSeparator used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './select/surface/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectSurface and asSelectSurface used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './select/trigger/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectTrigger and asSelectTrigger used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './select/value/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectValue and asSelectValue used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './select/viewport/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base SelectViewport and asSelectViewport used by closed-world compiler consumers; the component family is documented at ./select (P-BASE-SELECT).',
        },
        './dropdown/group/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DropdownGroup and asDropdownGroup used by closed-world compiler consumers; the component family is documented at ./dropdown (P-BASE-DROPDOWN-MENU).',
        },
        './dropdown/label/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DropdownLabel and asDropdownLabel used by closed-world compiler consumers; the component family is documented at ./dropdown (P-BASE-DROPDOWN-MENU).',
        },
        './dropdown/separator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DropdownSeparator and asDropdownSeparator used by closed-world compiler consumers; the component family is documented at ./dropdown (P-BASE-DROPDOWN-MENU).',
        },
        './dropdown/shortcut/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DropdownShortcut and asDropdownShortcut used by closed-world compiler consumers; the component family is documented at ./dropdown (P-BASE-DROPDOWN-MENU).',
        },
        './dropdown/trigger/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DropdownTrigger and asDropdownTrigger used by closed-world compiler consumers; the component family is documented at ./dropdown (P-BASE-DROPDOWN-MENU).',
        },
        './context-menu/trigger/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ContextMenuTrigger and asContextMenuTrigger used by closed-world compiler consumers; the component family is documented at ./context-menu (P-BASE-CONTEXT-MENU).',
        },
        './context-menu/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ContextMenuRoot and asContextMenuRoot used by closed-world compiler consumers; the component family is documented at ./context-menu (P-BASE-CONTEXT-MENU).',
        },
        './context-menu/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ContextMenuContent and asContextMenuContent used by closed-world compiler consumers; the component family is documented at ./context-menu (P-BASE-CONTEXT-MENU).',
        },
        './context-menu/item/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ContextMenuItem and asContextMenuItem used by closed-world compiler consumers; the component family is documented at ./context-menu (P-BASE-CONTEXT-MENU).',
        },
        './dropdown/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DropdownRoot and asDropdownRoot used by closed-world compiler consumers; the component family is documented at ./dropdown (P-BASE-DROPDOWN-MENU).',
        },
        './dropdown/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DropdownContent and asDropdownContent used by closed-world compiler consumers; the component family is documented at ./dropdown (P-BASE-DROPDOWN-MENU).',
        },
        './dropdown/item/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DropdownItem and asDropdownItem used by closed-world compiler consumers; the component family is documented at ./dropdown (P-BASE-DROPDOWN-MENU).',
        },
        './autocomplete/empty/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base AutocompleteEmpty and asAutocompleteEmpty. The family is documented at ./autocomplete (P-BASE-AUTOCOMPLETE).',
        },
        './autocomplete/group/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base AutocompleteGroup and asAutocompleteGroup. The family is documented at ./autocomplete (P-BASE-AUTOCOMPLETE).',
        },
        './autocomplete/label/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base AutocompleteLabel and asAutocompleteLabel. The family is documented at ./autocomplete (P-BASE-AUTOCOMPLETE).',
        },
        './autocomplete/separator/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base AutocompleteSeparator and asAutocompleteSeparator. The family is documented at ./autocomplete (P-BASE-AUTOCOMPLETE).',
        },
        './autocomplete/trigger/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base AutocompleteTrigger and asAutocompleteTrigger. The family is documented at ./autocomplete (P-BASE-AUTOCOMPLETE).',
        },
        './combobox/chip-remove/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base ComboboxChipRemove and asComboboxChipRemove. The family is documented at ./combobox (P-BASE-COMBOBOX).',
        },
        './combobox/chips/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base ComboboxChips and asComboboxChips. The family is documented at ./combobox (P-BASE-COMBOBOX).',
        },
        './combobox/empty/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base ComboboxEmpty and asComboboxEmpty. The family is documented at ./combobox (P-BASE-COMBOBOX).',
        },
        './combobox/group/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base ComboboxGroup and asComboboxGroup. The family is documented at ./combobox (P-BASE-COMBOBOX).',
        },
        './combobox/label/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base ComboboxLabel and asComboboxLabel. The family is documented at ./combobox (P-BASE-COMBOBOX).',
        },
        './combobox/separator/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base ComboboxSeparator and asComboboxSeparator. The family is documented at ./combobox (P-BASE-COMBOBOX).',
        },
        './combobox/trigger/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base ComboboxTrigger and asComboboxTrigger. The family is documented at ./combobox (P-BASE-COMBOBOX).',
        },
        './command/empty/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base CommandEmpty and asCommandEmpty. The family is documented at ./command (P-BASE-COMMAND).',
        },
        './command/group/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base CommandGroup and asCommandGroup. The family is documented at ./command (P-BASE-COMMAND).',
        },
        './command/label/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base CommandLabel and asCommandLabel. The family is documented at ./command (P-BASE-COMMAND).',
        },
        './command/separator/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base CommandSeparator and asCommandSeparator. The family is documented at ./command (P-BASE-COMMAND).',
        },
        './checkbox-group/all/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base CheckboxGroupAll and asCheckboxGroupAll. The family is documented at ./checkbox-group (P-BASE-CHECKBOX-GROUP).',
        },
        './checkbox-group/item/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base CheckboxGroupItem and asCheckboxGroupItem. The family is documented at ./checkbox-group (P-BASE-CHECKBOX-GROUP).',
        },
        './checkbox-group/root/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base CheckboxGroupRoot and asCheckboxGroupRoot. The family is documented at ./checkbox-group (P-BASE-CHECKBOX-GROUP).',
        },
        './field/control-setup': {
          kind: 'non-component',
          reason:
            'Setup function that connects a custom 0.4 control with a Field. It is documented at ./field (P-BASE-FIELD).',
        },
        './field/root/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FieldRoot. The family is documented at ./field (P-BASE-FIELD).',
        },
        './field/control/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FieldControl. The family is documented at ./field (P-BASE-FIELD).',
        },
        './field/textarea/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FieldTextarea. The family is documented at ./field (P-BASE-FIELD).',
        },
        './field/checkbox/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FieldCheckbox. The family is documented at ./field (P-BASE-FIELD).',
        },
        './field/switch/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FieldSwitch. The family is documented at ./field (P-BASE-FIELD).',
        },
        './field/select-trigger/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FieldSelectTrigger. The family is documented at ./field (P-BASE-FIELD).',
        },
        './field/radio-group/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FieldRadioGroup. The family is documented at ./field (P-BASE-FIELD).',
        },
        './form/root/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FormRoot. The family is documented at ./form (P-BASE-FORM).',
        },
        './form/field/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FormField. The family is documented at ./form (P-BASE-FORM).',
        },
        './radio-group/root/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base RadioGroupRoot. The family is documented at ./radio-group (P-BASE-RADIO-GROUP).',
        },
        './number-field/label/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base NumberFieldLabel. The family is documented at ./number-field (P-BASE-NUMBER-FIELD).',
        },
        './radio-group/item/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base RadioGroupItem. The family is documented at ./radio-group (P-BASE-RADIO-GROUP).',
        },
        './input-otp/root/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base InputOtpRoot. The family is documented at ./input-otp (P-BASE-INPUT-OTP).',
        },
        './input-otp/input/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base InputOtpInput. The family is documented at ./input-otp (P-BASE-INPUT-OTP).',
        },
        './input-otp/control/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base InputOtpControl. The family is documented at ./input-otp (P-BASE-INPUT-OTP).',
        },
        './input-otp/slot/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base InputOtpSlot. The family is documented at ./input-otp (P-BASE-INPUT-OTP).',
        },
        './number-field/root/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base NumberFieldRoot. The family is documented at ./number-field (P-BASE-NUMBER-FIELD).',
        },
        './number-field/input/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base NumberFieldInput. The family is documented at ./number-field (P-BASE-NUMBER-FIELD).',
        },
        './number-field/control/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base NumberFieldControl. The family is documented at ./number-field (P-BASE-NUMBER-FIELD).',
        },
        './toast/root/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base ToastRoot. The family is documented at ./toast (P-BASE-TOAST).',
        },
        './toast/viewport/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base ToastViewport. The family is documented at ./toast (P-BASE-TOAST).',
        },
        './field/description/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base FieldDescription and asFieldDescription used by closed-world compiler consumers; the component family is documented at ./field (P-BASE-FIELD).',
        },
        './field/label/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FieldLabel and asFieldLabel (P-BASE-FIELD-LABEL). The family is documented at ./field (P-BASE-FIELD).',
        },
        './field/error/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FieldError and asFieldError. The family is documented at ./field (P-BASE-FIELD).',
        },
        './field/validity/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base FieldValidity and asFieldValidity. The family is documented at ./field (P-BASE-FIELD).',
        },
        './form/reset/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base FormReset and asFormReset used by closed-world compiler consumers; the component family is documented at ./form (P-BASE-FORM).',
        },
        './form/submit/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base FormSubmit and asFormSubmit used by closed-world compiler consumers; the component family is documented at ./form (P-BASE-FORM).',
        },
        './number-field/decrement/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base NumberFieldDecrement and asNumberFieldDecrement. The family is documented at ./number-field (P-BASE-NUMBER-FIELD).',
        },
        './number-field/increment/proto': {
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base NumberFieldIncrement and asNumberFieldIncrement. The family is documented at ./number-field (P-BASE-NUMBER-FIELD).',
        },
        './radio-group/indicator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base RadioGroupIndicator and asRadioGroupIndicator used by closed-world compiler consumers; the component family is documented at ./radio-group (P-BASE-RADIO-GROUP).',
        },
        './toast/action/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ToastAction and asToastAction used by closed-world compiler consumers; the component family is documented at ./toast (P-BASE-TOAST).',
        },
        './toast/close/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ToastClose and asToastClose used by closed-world compiler consumers; the component family is documented at ./toast (P-BASE-TOAST).',
        },
        './toast/description/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ToastDescription and asToastDescription used by closed-world compiler consumers; the component family is documented at ./toast (P-BASE-TOAST).',
        },
        './toast/title/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base ToastTitle and asToastTitle used by closed-world compiler consumers; the component family is documented at ./toast (P-BASE-TOAST).',
        },
        './drawer/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Drawer Root used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './drawer/overlay/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Drawer Mask used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './drawer/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Drawer Content used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './drawer/handle/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Drawer Handle used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './drawer/accepted-side/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base Drawer AcceptedSide used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './drawer/description/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DrawerDescription and asDrawerDescription used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './drawer/title/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DrawerTitle and asDrawerTitle used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './input-otp/separator/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base InputOtpSeparator and asInputOtpSeparator used by closed-world compiler consumers; the component family is documented at ./input-otp (P-BASE-INPUT-OTP).',
        },
        './drawer/footer/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DrawerFooter and asDrawerFooter used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './drawer/header/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DrawerHeader and asDrawerHeader used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './drawer/trigger/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DrawerTrigger and asDrawerTrigger used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './drawer/close/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DrawerClose and asDrawerClose used by closed-world compiler consumers; the component family is documented at ./drawer (P-BASE-DRAWER).',
        },
        './data-table/previous/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DataTablePrevious and asDataTablePrevious used by closed-world compiler consumers; the component family is documented at ./data-table (P-BASE-DATA-TABLE).',
        },
        './data-table/next/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DataTableNext and asDataTableNext used by closed-world compiler consumers; the component family is documented at ./data-table (P-BASE-DATA-TABLE).',
        },
        './calendar/previous/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CalendarPrevious and asCalendarPrevious used by closed-world compiler consumers; the component family is documented at ./calendar (P-BASE-CALENDAR).',
        },
        './calendar/next/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CalendarNext and asCalendarNext used by closed-world compiler consumers; the component family is documented at ./calendar (P-BASE-CALENDAR).',
        },
        './calendar/caption/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CalendarCaption and asCalendarCaption used by closed-world compiler consumers; the component family is documented at ./calendar (P-BASE-CALENDAR).',
        },
        './calendar/weekdays/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base CalendarWeekdays and asCalendarWeekdays used by closed-world compiler consumers; the component family is documented at ./calendar (P-BASE-CALENDAR).',
        },
        './virtual-list/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base VirtualListContent and asVirtualListContent used by closed-world compiler consumers; the component family is documented at ./virtual-list (P-BASE-VIRTUAL-LIST).',
        },
        './virtual-list/viewport/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base VirtualListViewport and asVirtualListViewport used by closed-world compiler consumers; the component family is documented at ./virtual-list (P-BASE-VIRTUAL-LIST).',
        },
        './dialog/authoring': {
          kind: 'non-component',
          reason:
            'Pure 0.4 anatomy family entry for Base Dialog used by closed-world compiler consumers; the component family is documented at ./dialog (P-BASE-DIALOG).',
        },
        './alert-dialog/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base AlertDialogRoot and asAlertDialogRoot used by closed-world compiler consumers; the component family is documented at ./alert-dialog (P-BASE-ALERT-DIALOG).',
        },
        './alert-dialog/overlay/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base AlertDialogMask and asAlertDialogMask used by closed-world compiler consumers; the component family is documented at ./alert-dialog (P-BASE-ALERT-DIALOG).',
        },
        './alert-dialog/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base AlertDialogContent and asAlertDialogContent used by closed-world compiler consumers; the component family is documented at ./alert-dialog (P-BASE-ALERT-DIALOG).',
        },
        './dialog/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DialogRoot and asDialogRoot used by closed-world compiler consumers; the component family is documented at ./dialog (P-BASE-DIALOG).',
        },
        './dialog/overlay/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DialogMask and asDialogMask used by closed-world compiler consumers; the component family is documented at ./dialog (P-BASE-DIALOG).',
        },
        './dialog/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DialogContent and asDialogContent used by closed-world compiler consumers; the component family is documented at ./dialog (P-BASE-DIALOG).',
        },
        './dialog/title/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DialogTitle and asDialogTitle used by closed-world compiler consumers; the component family is documented at ./dialog (P-BASE-DIALOG).',
        },
        './dialog/description/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base DialogDescription and asDialogDescription used by closed-world compiler consumers; the component family is documented at ./dialog (P-BASE-DIALOG).',
        },
        './alert-dialog/authoring': {
          kind: 'non-component',
          reason:
            'Pure 0.4 anatomy family entry for Base AlertDialog used by closed-world compiler consumers; the component family is documented at ./alert-dialog (P-BASE-ALERT-DIALOG).',
        },
        './alert-dialog/title/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base AlertDialogTitle and asAlertDialogTitle used by closed-world compiler consumers; the component family is documented at ./alert-dialog (P-BASE-ALERT-DIALOG).',
        },
        './alert-dialog/description/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base AlertDialogDescription and asAlertDialogDescription used by closed-world compiler consumers; the component family is documented at ./alert-dialog (P-BASE-ALERT-DIALOG).',
        },
        './hover-card/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base HoverCardRoot and asHoverCardRoot used by closed-world compiler consumers; the component family is documented at ./hover-card (P-BASE-HOVER-CARD).',
        },
        './hover-card/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base HoverCardContent and asHoverCardContent used by closed-world compiler consumers; the component family is documented at ./hover-card (P-BASE-HOVER-CARD).',
        },
        './hover-card/trigger/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base HoverCardTrigger and asHoverCardTrigger used by closed-world compiler consumers; the component family is documented at ./hover-card (P-BASE-HOVER-CARD).',
        },
        './popover/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base PopoverRoot and asPopoverRoot used by closed-world compiler consumers; the component family is documented at ./popover (P-BASE-POPOVER).',
        },
        './popover/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base PopoverContent and asPopoverContent used by closed-world compiler consumers; the component family is documented at ./popover (P-BASE-POPOVER).',
        },
        './popover/trigger/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base PopoverTrigger and asPopoverTrigger used by closed-world compiler consumers; the component family is documented at ./popover (P-BASE-POPOVER).',
        },
        './popover/close/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base PopoverClose and asPopoverClose used by closed-world compiler consumers; the component family is documented at ./popover (P-BASE-POPOVER).',
        },
        './popover/title/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base PopoverTitle and asPopoverTitle used by closed-world compiler consumers; the component family is documented at ./popover (P-BASE-POPOVER).',
        },
        './popover/description/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base PopoverDescription and asPopoverDescription used by closed-world compiler consumers; the component family is documented at ./popover (P-BASE-POPOVER).',
        },
        './tooltip/content/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base TooltipContent and setupTooltipContent used by closed-world compiler consumers; the component family is documented at ./tooltip (P-BASE-TOOLTIP).',
        },
        './tooltip/group/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base TooltipGroup and asTooltipGroup used by closed-world compiler consumers; the component family is documented at ./tooltip (P-BASE-TOOLTIP-GROUP).',
        },
        './tooltip/root/proto': {
          kind: 'non-component',
          reason:
            'Pure 0.4 authoring entry for Base TooltipRoot and asTooltipRoot used by closed-world compiler consumers; the component family is documented at ./tooltip (P-BASE-TOOLTIP).',
        },
        './tooltip/trigger/proto': {
          kind: 'non-component',
          reason:
            'Compiler subpath for the atomic 0.4 migration of Base TooltipTrigger and asTooltipTrigger. The family is documented at ./tooltip (P-BASE-TOOLTIP).',
        },
      },
    },
    {
      id: 'shadcn',
      packageName: '@proto.ui/prototypes-shadcn',
      detailPrefix: 'ui-libraries/shadcn',
      catalogPrefix: 'P-SHADCN-',
      familyAliases: {
        ...styledPartFamilies,
        'tabs/indicator/proto': 'tabs',
        dropdown: 'dropdown-menu',
      },
      exportClassifications: {
        '.': {
          kind: 'library-root',
          reason: 'The root export aggregates the documented component families.',
        },
        './component-presets': {
          kind: 'non-component',
          reason: 'Component preset metadata supports tooling and is not a component family.',
        },
      },
    },
    {
      id: 'brutalist',
      packageName: '@proto.ui/prototypes-brutalist',
      detailPrefix: 'ui-libraries/brutalist/components',
      catalogPrefix: 'P-BRUTALIST-',
      familyAliases: {
        ...styledPartFamilies,
        dropdown: 'dropdown-menu',
        'number-field/root/proto': 'number-field',
        'number-field/label/proto': 'number-field',
        'number-field/input/proto': 'number-field',
        'number-field/control/proto': 'number-field',
        'number-field/increment/proto': 'number-field',
        'number-field/decrement/proto': 'number-field',
        'resizable/proto': 'resizable',
      },
      familyRoutes: {
        accordion: 'ui-libraries/brutalist/accordion',
        field: 'ui-libraries/brutalist/field',
        fieldset: 'ui-libraries/brutalist/fieldset',
        form: 'ui-libraries/brutalist/form',
        'checkbox-group': 'ui-libraries/brutalist/checkbox-group',
        progress: 'ui-libraries/brutalist/progress',
        meter: 'ui-libraries/brutalist/meter',
        slider: 'ui-libraries/brutalist/slider',
        'number-field': 'ui-libraries/brutalist/number-field',
        'input-otp': 'ui-libraries/brutalist/input-otp',
      },
      exportClassifications: {
        '.': {
          kind: 'library-root',
          reason: 'The root export aggregates the documented component families.',
        },
        './theme': {
          kind: 'non-component',
          reason:
            'The theme export contains design tokens and stylesheet metadata, not a component family.',
        },
      },
    },
    {
      id: 'lucide',
      packageName: '@proto.ui/prototypes-lucide',
      overviewSlug: 'ui-libraries/lucide',
      catalogPrefix: 'P-LUCIDE-',
      exportClassifications: {
        '.': {
          kind: 'library-root',
          reason: 'The root export is represented by the searchable icon-library overview.',
        },
        './icons': {
          kind: 'overview-only',
          catalogId: 'P-LUCIDE-ICON',
          reason:
            'Thousands of generated glyphs share one catalog protocol and one searchable overview.',
        },
        './icons/*': {
          kind: 'overview-only',
          catalogId: 'P-LUCIDE-ICON',
          reason:
            'Per-icon entrypoints are generated specializations of one protocol, not standalone pages.',
        },
        './manifest': {
          kind: 'non-component',
          reason: 'Generated icon metadata is a tooling surface, not a component family.',
        },
        './snippets': {
          kind: 'non-component',
          reason: 'Generated usage snippets are tooling data, not a component family.',
        },
        './loaders': {
          kind: 'non-component',
          reason: 'Dynamic loader helpers are delivery infrastructure, not a component family.',
        },
        './all': {
          kind: 'non-component',
          reason: 'The all-icons barrel is an aggregate delivery surface, not a separate family.',
        },
      },
    },
  ],
};
