// Every official part either compiles to a target or gets a source-bound diagnostic. The native
// lists are the parts that compile. The Web lists are the parts that do not, and every module that
// compiles type-checks. A new capability changes them here and nowhere else.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { analyzeProtoProgram, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { htmlElementMembers } from '../src/support/typescript-lib-members.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitReact } from '../src/targets/react.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const prototypes = path.join(root, 'packages/prototypes');
const libraries5 = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'];
const flutterPanels = [
  ...libraries5.flatMap((library) => [
    `${library}/date-picker/content`,
    `${library}/popover/content`,
  ]),
  ...libraries5.flatMap((library) => [
    `${library}/alert-dialog/content`,
    `${library}/dialog/content`,
  ]),
  'brutalist/command/dialog-content',
  'shadcn/command/dialog-content',
];
const flutterOverlays = [
  ...flutterPanels,
  'base/alert-dialog/overlay',
  'base/dialog/overlay',
  'base/drawer/overlay',
  ...['brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map((library) => `${library}/drawer/mask`),
  'duostrap/alert-dialog/mask',
  'duostrap/dialog/mask',
  'brutalist/alert-dialog/mask',
  'brutalist/dialog/overlay',
  'liquid-glass/alert-dialog/mask',
  'liquid-glass/dialog/mask',
  'shadcn/alert-dialog/mask',
  'shadcn/command/dialog-mask',
  'shadcn/dialog/overlay',
];
// The parts of a month and of a date field that a file exports by name, and their roots.
const calendarTexts = [
  ...['Grid', 'Heading', 'Row', 'Weekday'].map((part) => `base/calendar/calendar#calendar${part}`),
  'base/date-picker/date-picker#datePickerValue',
];
const calendarOwners = [
  'base/calendar/calendar',
  'base/calendar/calendar#calendarDay',
  'base/date-picker/date-picker',
  'base/date-picker/date-picker#datePickerDay',
  'base/date-picker/date-picker#datePickerTrigger',
];
const calendarCurrent = [
  'base/calendar/calendar#calendarDay current',
  'base/date-picker/date-picker#datePickerDay current',
];
/** They hear a control, and have no relation of their own. */
const fieldRoots = ['base', 'shadcn'].flatMap((library) =>
  ['field/root', 'form/field', 'form/root'].map((part) => `${library}/${part}`)
);
const radioParts = ['base', 'shadcn'].flatMap((library) =>
  ['item', 'root'].map((part) => `${library}/radio-group/${part}`)
);
const fieldControls = [
  'base/checkbox-group/root',
  'shadcn/checkbox-group/root',
  ...['base', 'shadcn'].flatMap((library) =>
    ['checkbox', 'control', 'radio-group', 'textarea'].map((part) => `${library}/field/${part}`)
  ),
  'base/field/select-trigger',
  'base/field/switch',
];
// A complete form skin can emit a shared GPUI module even when its owner and
// context must be provided by a neighbouring component at link time.
const glassFormParts = [
  'checkbox-group/root',
  'field/control',
  'field/root',
  'field/select-trigger',
  'field/switch',
  'field/textarea',
  'form/field',
  'form/root',
  'input-otp/control',
  'input-otp/input',
  'input-otp/root',
  'input-otp/slot',
  'number-field/control',
  'number-field/input',
  'number-field/label',
  'number-field/root',
  'radio-group/item',
  'radio-group/root',
].map((part) => `liquid-glass/${part}`);
const glassFieldFlutterWarnings = [
  ...[
    'checkbox-group/root',
    'field/control',
    'field/select-trigger',
    'field/switch',
    'field/textarea',
    'input-otp/control',
    'number-field/control',
  ].flatMap((part) =>
    ['busy', 'labelledBy', 'describedBy', 'errorMessage'].map((fact) => `${part} ${fact}`)
  ),
  'field/control minLength',
  'field/select-trigger hasPopup',
  'field/select-trigger combobox',
  'field/textarea minLength',
  'field/textarea wrap',
  'form/root busy',
  'number-field/control spinbutton',
  'number-field/input labelledBy',
  'number-field/input spinbutton',
  'radio-group/item focusSelf',
].map((warning) => `liquid-glass/${warning}`);
const numberFields = ['base', 'brutalist', 'shadcn'].map((library) => `${library}/number-field`);
const codeFamilies = ['base/input-otp', 'shadcn/input-otp', ...numberFields];
const codeParts = [
  ...numberFields.map((family) => `${family}/label`),
  ...codeFamilies.flatMap((family) =>
    ['control', 'input', 'root'].map((part) => `${family}/${part}`)
  ),
];
const checkboxGroupParts = [
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/checkbox-group/all`,
    `${library}/checkbox-group/item`,
  ]),
];
const numberFieldSteps = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap(
  (library) => [`${library}/number-field/decrement`, `${library}/number-field/increment`]
);
const searchGroups = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap(
  (library) => [
    `${library}/autocomplete/group`,
    `${library}/combobox/group`,
    `${library}/command/group`,
  ]
);
const searchChips = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
  (library) => `${library}/combobox/chips`
);
const virtualListContents = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
  (library) => `${library}/virtual-list/content`
);
const both = [
  ...searchChips,
  ...virtualListContents,
  'base/virtual-list/viewport',
  'liquid-glass/context-menu/shortcut',
  'liquid-glass/menubar/shortcut',
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/calendar/caption`,
    `${library}/calendar/weekdays`,
  ]),
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/autocomplete/empty`,
    `${library}/autocomplete/label`,
    `${library}/autocomplete/separator`,
    `${library}/combobox/empty`,
    `${library}/combobox/label`,
    `${library}/combobox/separator`,
    `${library}/command/empty`,
    `${library}/command/label`,
    `${library}/command/separator`,
  ]),
  'liquid-glass/fieldset/rows',
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/field/error`,
    `${library}/field/validity`,
    `${library}/input/root`,
    `${library}/textarea/root`,
  ]),
  'shadcn/input-shell/control',
  ...['meter', 'progress'].flatMap((name) => [
    `base/${name}/indicator`,
    `base/${name}/track`,
    `base/${name}/value`,
  ]),
  // These hide themselves from assistive technology with `tree({ hidden })`.
  ...['meter', 'progress'].flatMap((name) => [
    ...['brutalist', 'duostrap', 'shadcn'].map((library) => `${library}/${name}/track`),
    ...['brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
      (library) => `${library}/${name}/value`
    ),
  ]),
  'base/button/focus-retained-visibility',
  'base/surface/root',
  'base/text/root',
  'brutalist/badge/root',
  'brutalist/card/content',
  'brutalist/card/footer',
  'brutalist/card/header',
  'brutalist/card/root',
  'brutalist/skeleton/root',
  'brutalist/spinner/root',
  'brutalist/text/root',
  'duostrap/text/root',
  'liquid-glass/text/root',
  'shadcn/card/content',
  'shadcn/card/footer',
  'shadcn/card/header',
  'shadcn/command/input-wrapper',
  'shadcn/style-scope/scope04',
  ...['base', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/select/item-text`,
    `${library}/select/separator`,
  ]),
  ...['base', 'duostrap', 'liquid-glass', 'shadcn'].map((library) => `${library}/select/viewport`),
  'base/select/surface',
  'duostrap/select/surface',
  'shadcn/text/root',
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/drawer/footer`,
    `${library}/drawer/header`,
    `${library}/dropdown/shortcut`,
    `${library}/input-otp/separator`,
  ]),
  ...['brutalist', 'duostrap', 'shadcn'].flatMap((library) => [
    `${library}/alert-dialog/footer`,
    `${library}/dialog/footer`,
    `${library}/dialog/header`,
  ]),
  'brutalist/alert-dialog/header',
  'shadcn/alert-dialog/header',
  ...['base', 'brutalist', 'duostrap', 'shadcn'].flatMap((library) => [
    `${library}/button/button`,
    `${library}/toggle/toggle`,
  ]),
  ...['brutalist', 'duostrap', 'shadcn'].map((library) => `${library}/surface/root`),
  'shadcn/card/root',
  'shadcn/input-shell/root',
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
    (library) => `${library}/select/value`
  ),
];
const brutalistSelectParts = ['root', 'trigger', 'content', 'item'].map(
  (part) => `brutalist/select/${part}`
);
const sliderValuesParts = ['base', 'brutalist'].flatMap((library) =>
  ['root', 'track', 'thumb', 'indicator', 'label', 'value'].map(
    (part) => `${library}/slider/values-${part}`
  )
);
const resizableParts = [
  ...['base', 'duostrap'].flatMap((family) =>
    ['root', 'panel', 'handle'].map((part) => `${family}/resizable/${part}`)
  ),
  'brutalist/resizable/resizable',
  'brutalist/resizable/resizable#resizablePanel',
  'brutalist/resizable/resizable#resizableHandle',
  'liquid-glass/resizable/root',
  'liquid-glass/resizable/panel',
];
const carouselParts = [
  ...['root', 'viewport', 'slide'].map((part) => `base/carousel/${part}`),
  'brutalist/carousel/carousel',
  'brutalist/carousel/carousel#carouselViewport',
  'brutalist/carousel/carousel#carouselSlide',
];
const shadcnLayoutParts = [
  ...['root', 'viewport', 'slide'].map((part) => `shadcn/carousel/${part}`),
  ...['root', 'panel', 'handle'].map((part) => `shadcn/resizable/${part}`),
  'shadcn/slider/field-thumb',
  ...['root', 'track', 'thumb', 'indicator', 'label', 'value'].map(
    (part) => `shadcn/slider/values-${part}`
  ),
];
// These three parts draw an owned decoration. Flutter does not lower that capability.
const shadcnFlutterDecoratedSliders = new Set([
  'shadcn/slider/field-thumb',
  'shadcn/slider/values-track',
  'shadcn/slider/values-thumb',
]);
const gpui = [
  ...calendarTexts,
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/alert-dialog/root`,
    `${library}/dialog/root`,
  ]),
  'shadcn/select/surface',
  ...both,
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/image/root`,
    `${library}/slider/label`,
    `${library}/slider/indicator`,
    `${library}/slider/value`,
  ]),
  // These paint their exposed percentage as a pure width fraction on the root.
  ...['brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/meter/indicator`,
    `${library}/progress/indicator`,
  ]),
  'duostrap/switch/thumb',
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/async-region/root`,
    `${library}/checkbox/root`,
    `${library}/checkbox/indicator`,
    `${library}/dropdown/separator`,
    `${library}/live-region/root`,
    `${library}/radio-group/indicator`,
  ]),
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
    (library) => `${library}/accordion/heading`
  ),
  ...libraries5.flatMap((library) => [`${library}/label/root`, `${library}/scroll-area/viewport`]),
  'base/scroll-area/root',
  'base/scroll-area/scrollbar',
  'base/scroll-area/thumb',
  'base/native-file-input/root',
  'base/selectable-row/root',
  'base/separator/root',
  'base/input-otp/slot',
  'shadcn/input-otp/slot',
  'base/switch/root',
  'base/switch/thumb',
  'brutalist/scroll-area/root',
  'brutalist/scroll-area/scrollbar',
  'brutalist/scroll-area/thumb',
  'brutalist/separator/root',
  'duostrap/scroll-area/root',
  'duostrap/scroll-area/scrollbar',
  'duostrap/scroll-area/thumb',
  'duostrap/separator/root',
  'duostrap/switch/root',
  // These ask for glass.
  'liquid-glass/button/button',
  'liquid-glass/meter/track',
  'liquid-glass/progress/track',
  'liquid-glass/scroll-area/thumb',
  'liquid-glass/select/surface',
  'liquid-glass/switch/root',
  'liquid-glass/switch/thumb',
  'liquid-glass/toggle/toggle',
  'liquid-glass/scroll-area/root',
  'liquid-glass/scroll-area/scrollbar',
  'liquid-glass/separator/root',
  'liquid-glass/surface/root',
  'shadcn/scroll-area/root',
  'shadcn/scroll-area/scrollbar',
  'shadcn/scroll-area/thumb',
  'shadcn/separator/root',
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/alert-dialog/description`,
    `${library}/alert-dialog/title`,
    `${library}/dialog/description`,
    `${library}/dialog/title`,
    `${library}/drawer/description`,
    `${library}/drawer/title`,
    `${library}/dropdown/label`,
    `${library}/field/description`,
    `${library}/fieldset/description`,
    `${library}/fieldset/legend`,
    `${library}/meter/label`,
    `${library}/popover/description`,
    `${library}/popover/title`,
    `${library}/progress/label`,
    `${library}/toast/description`,
    `${library}/toast/title`,
  ]),
  ...['base', 'duostrap', 'liquid-glass', 'shadcn'].map((library) => `${library}/select/label`),
];
const commandLibraries = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'];
const dialogTriggers = commandLibraries.map((library) => `${library}/dialog/trigger`);
const dialogCommands = [
  ...dialogTriggers,
  ...commandLibraries.map((library) => `${library}/dialog/close`),
  ...['brutalist', 'duostrap', 'shadcn'].map((library) => `${library}/dialog/close-icon`),
];
const drawerTriggers = commandLibraries.map((library) => `${library}/drawer/trigger`);
const drawerCommands = [
  ...drawerTriggers,
  ...commandLibraries.map((library) => `${library}/drawer/close`),
];
const alertDialogTriggers = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
  (library) => `${library}/alert-dialog/trigger`
);
const alertDialogCommands = [
  ...alertDialogTriggers,
  ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/alert-dialog/action`,
    `${library}/alert-dialog/cancel`,
  ]),
];
const tooltipTriggers = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
  (library) => `${library}/tooltip/trigger`
);
// GPUI moves a root with springs, but it does not scale it, stretch it or light it, and its glass
// is no lens over the parts under it.
const gpuiMotionWarnings = [
  [
    ['alert-dialog/action', 'alert-dialog/cancel', 'dialog/close', 'drawer/close'],
    ['grow', 'hoverLight', 'light', 'pull'],
  ],
  [
    [
      'alert-dialog/trigger',
      'autocomplete/trigger',
      'button/button',
      'combobox/trigger',
      'dialog/trigger',
      'drawer/trigger',
      'dropdown/trigger',
      'field/select-trigger',
      'form/reset',
      'form/submit',
      'popover/trigger',
      'tabs/list',
      'toggle/toggle',
      'toolbar/root',
    ],
    ['grow', 'light', 'pull'],
  ],
  [['select/surface'], ['fromAnchor', 'light']],
  [
    ['alert-dialog/content', 'dialog/content'],
    ['light', 'pull', 'scale'],
  ],
  [
    ['popover/content', 'date-picker/content'],
    ['fold', 'scale'],
  ],
  [['drawer/content'], ['glass', 'scale']],
  [['slider/thumb'], ['lens', 'scale', 'stretch']],
  [['switch/thumb'], ['lens', 'scale']],
  [['tabs/indicator'], ['grow', 'growAcross', 'lens', 'stretch']],
  [['toggle-group/indicator'], ['grow', 'growAcross', 'lens']],
].flatMap(([parts, facts]) =>
  parts.flatMap((part) => facts.map((fact) => `liquid-glass/${part} ${fact}`))
);

const libraries = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'];
const gpuiOwners = [
  'accordion',
  'alert-dialog',
  'collapsible',
  'dialog',
  'drawer',
  'dropdown',
  'popover',
].map((family) => `${family}/trigger`);
const menus = ['base/context-menu', 'base/dropdown'];
const menuRows = ['item', 'checkbox-item', 'radio-item', 'sub-trigger'];
const menuPanels = ['content', 'sub-content'];
const menuParts = menus
  .flatMap((menu) =>
    ['root', 'radio-group', 'sub', ...menuPanels, ...menuRows].map((part) => `${menu}/${part}`)
  )
  .concat(['trigger', 'group', 'label', 'separator'].map((part) => `base/context-menu/${part}`));
// The parts of a menu that GPUI compiles without a shared binding.
const menuPartsAlone = ['dropdown/radio-group', 'context-menu/radio-group']
  .concat(['context-menu/label', 'context-menu/separator'])
  .map((part) => `base/${part}`);
// GPUI names no element for another one, and AccessKit reads the size of a set from its container.
const gpuiRelationWarnings = libraries
  .flatMap((library) =>
    [
      ...[...gpuiOwners, 'drawer/handle', 'tabs/trigger', 'tree/item'].map(
        (part) => `${part} controls`
      ),
      'tree/item setSize',
    ].map((warning) => `${library}/${warning}`)
  )
  .concat(
    'base/date-picker/date-picker#datePickerTrigger controls',
    ...calendarCurrent,
    ...[
      'base/field/select-trigger controls',
      'liquid-glass/field/select-trigger controls',
      'base/select/trigger controls',
    ],
    ...['base/select/content id', 'base/select/content target'],
    'brutalist/select/trigger controls',
    'brutalist/select/content id',
    'brutalist/select/content target',
    'base/context-menu/trigger controls',
    ...menus.flatMap((menu) => [
      `${menu}/sub-trigger controls`,
      ...menuPanels.flatMap((part) => [
        `${menu}/${part} id`,
        `${menu}/${part} excludeAnchorTranslation`,
      ]),
    ])
  );

const gpuiMasks = [
  ...['base', 'brutalist', 'shadcn'].map((library) => `${library}/dialog/overlay`),
  ...['brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
    `${library}/alert-dialog/mask`,
    `${library}/drawer/mask`,
  ]),
  'base/alert-dialog/overlay',
  'base/drawer/overlay',
  'duostrap/dialog/mask',
  'liquid-glass/dialog/mask',
  'shadcn/command/dialog-mask',
];
const gpuiPanels = [
  ...libraries5.flatMap((library) => [
    `${library}/alert-dialog/content`,
    `${library}/dialog/content`,
    `${library}/drawer/content`,
    `${library}/drawer/handle`,
  ]),
  'brutalist/command/dialog-content',
  'shadcn/command/dialog-content',
];

const partsThatCallOnTheWayOut = [
  'base',
  'brutalist',
  'duostrap',
  'liquid-glass',
  'shadcn',
].flatMap((library) => [
  ...(['base', 'shadcn'].includes(library) ? [`${library}/toast/root`] : []),
  `${library}/hover-card/content`,
  `${library}/tooltip/content`,
  `${library}/autocomplete/trigger`,
  `${library}/combobox/trigger`,
  `${library}/combobox/chip-remove`,
  `${library}/hover-card/trigger`,
  `${library}/toast/action`,
  `${library}/tooltip/root`,
  `${library}/tooltip/trigger`,
]);
const targets = {
  gpui: {
    emit: (component, onWarning) => emitGpui(component, { onWarning }),
    warns: [...gpuiMotionWarnings, ...gpuiRelationWarnings],
    compiles: [...gpui, ...gpuiMasks, ...menuPartsAlone, 'liquid-glass/input-otp/slot'],
  },
  // As in the project build: every Context key and family is a module that its users name.
  'gpui with shared modules': {
    emit: (component, onWarning) =>
      emitGpui(component, {
        onWarning,
        shared: new Map(
          [...(component.families ?? []), ...component.keys.map(({ binding }) => binding)].map(
            ({ id }, index) => [id, `super::shared_${index}`]
          )
        ),
      }),
    warns: [...gpuiMotionWarnings, ...gpuiRelationWarnings],
    compiles: [
      ...gpui,
      ...gpuiMasks,
      ...gpuiPanels,
      ...sliderValuesParts,
      ...resizableParts,
      'liquid-glass/resizable/handle',
      ...glassFormParts,
      ...carouselParts,
      ...brutalistSelectParts,
      ...shadcnLayoutParts,
      'base/slider/field-thumb',
      'brutalist/slider/field-thumb',
      ...menuParts,
      ...calendarOwners,
      ...radioParts,
      'base/select/content',
      'base/select/item',
      'base/select/root',
      'base/select/trigger',
      ...fieldControls,
      ...fieldRoots,
      ...codeParts,
      'base/toast/root',
      'shadcn/toast/root',
      'base/toast/viewport',
      'shadcn/toast/viewport',
      ...libraries.map((library) => `${library}/drawer/root`),
      'liquid-glass/slider/thumb',
      'liquid-glass/slider/track',
      'liquid-glass/tabs/indicator',
      'liquid-glass/toggle-group/indicator',
      'shadcn/switch/thumb',
      'shadcn/slider/thumb',
      'shadcn/slider/track',
      'shadcn/tabs/trigger',
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/slider/root`
      ),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/accordion/root`
      ),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/collapsible/root`
      ),
      ...['base', 'brutalist', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/collapsible/content`
      ),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/tabs/root`
      ),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/dropdown/group`,
        `${library}/fieldset/root`,
        `${library}/meter/root`,
        `${library}/progress/root`,
        `${library}/hover-card/root`,
        `${library}/hover-card/content`,
        `${library}/tooltip/content`,
        `${library}/popover/content`,
        `${library}/date-picker/content`,
        `${library}/toggle-group/root`,
        `${library}/toolbar/root`,
        `${library}/tooltip/group`,
        `${library}/toolbar/separator`,
      ]),
      ...['base', 'duostrap', 'liquid-glass', 'shadcn'].map((library) => `${library}/select/group`),
      'duostrap/collapsible/content',
      'base/toggle-group/indicator',
      ...['base', 'duostrap', 'shadcn'].map((library) => `${library}/tabs/indicator`),
      // These ask another part of their family for an action or the focus.
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) =>
        [
          'accordion/item',
          'alert-dialog/action',
          'alert-dialog/cancel',
          'autocomplete/group',
          'autocomplete/trigger',
          'calendar/next',
          'calendar/previous',
          'carousel/next',
          'carousel/previous',
          'combobox/chip-remove',
          'combobox/group',
          'combobox/trigger',
          'command/group',
          'data-table/next',
          'data-table/previous',
          'dialog/close',
          'drawer/close',
          'form/reset',
          'form/submit',
          'hover-card/trigger',
          'message-scroller/jump',
          'number-field/decrement',
          'number-field/increment',
          'popover/close',
          'popover/root',
          'toast/action',
          'toast/close',
          'toggle-group/item',
          'toolbar/button',
          'tooltip/root',
          'tree/toggle',
        ].map((part) => `${library}/${part}`)
      ),
      ...libraries.flatMap((library) =>
        [
          ...gpuiOwners,
          'checkbox-group/all',
          'checkbox-group/item',
          'field/label',
          'tabs/content',
          'tabs/list',
          'tooltip/trigger',
          'tree/group',
          'tree/item',
          'tree/root',
        ].map((part) => `${library}/${part}`)
      ),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass'].map(
        (library) => `${library}/tabs/trigger`
      ),
      ...['base', 'liquid-glass', 'shadcn'].map((library) => `${library}/accordion/content`),
      ...['base', 'brutalist', 'duostrap'].flatMap((library) => [
        `${library}/slider/thumb`,
        `${library}/slider/track`,
      ]),
      ...['brutalist', 'duostrap', 'shadcn'].map((library) => `${library}/dialog/close-icon`),
    ],
  },
  flutter: {
    emit: (component, onWarning) => emitFlutter(component, { onWarning }),
    compiles: [
      ...calendarTexts,
      ...calendarOwners,
      ...sliderValuesParts,
      ...resizableParts,
      ...glassFormParts,
      ...carouselParts,
      ...brutalistSelectParts,
      ...shadcnLayoutParts.filter((part) => !shadcnFlutterDecoratedSliders.has(part)),
      'base/slider/field-thumb',
      'brutalist/slider/field-thumb',
      ...libraries.map((library) => `${library}/drawer/handle`),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass'].map(
        (library) => `${library}/drawer/content`
      ),
      'base/select/root',
      'base/selectable-row/root',
      ...['slider/thumb', 'switch/thumb', 'tabs/indicator', 'toggle-group/indicator'].map(
        (part) => `liquid-glass/${part}`
      ),
      ...radioParts,
      'base/select/item',
      'base/select/trigger',
      'base/input-otp/slot',
      'shadcn/input-otp/slot',
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/tree/group`,
        `${library}/tree/item`,
        `${library}/tree/root`,
        `${library}/tree/toggle`,
      ]),
      ...flutterOverlays,
      ...menuParts,
      'base/toast/viewport',
      'shadcn/toast/viewport',
      ...searchGroups,
      ...partsThatCallOnTheWayOut,
      ...both,
      ...checkboxGroupParts,
      ...numberFieldSteps,
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/slider/root`,
        `${library}/slider/label`,
        `${library}/slider/indicator`,
        `${library}/slider/value`,
      ]),
      ...['base', 'brutalist', 'duostrap'].flatMap((library) => [
        `${library}/slider/thumb`,
        `${library}/slider/track`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/label/root`
      ),
      ...['liquid-glass', 'shadcn'].map((library) => `${library}/accordion/trigger`),
      'liquid-glass/toolbar/root',
      ...['brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/meter/indicator`,
        `${library}/progress/indicator`,
      ]),
      'duostrap/switch/thumb',
      'shadcn/switch/thumb',
      ...['base', 'brutalist', 'duostrap', 'shadcn'].map((library) => `${library}/accordion/item`),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/accordion/root`
      ),
      ...['base', 'brutalist', 'duostrap'].map((library) => `${library}/accordion/trigger`),
      ...['base', 'liquid-glass', 'shadcn'].map((library) => `${library}/accordion/content`),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/accordion/heading`
      ),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/dropdown/group`,
        `${library}/fieldset/root`,
        `${library}/form/reset`,
        `${library}/form/submit`,
      ]),
      ...['base', 'duostrap', 'liquid-glass', 'shadcn'].map((library) => `${library}/select/group`),
      'liquid-glass/accordion/item',
      'liquid-glass/collapsible/trigger',
      'liquid-glass/checkbox/root',
      'duostrap/switch/root',
      'liquid-glass/switch/root',
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/collapsible/root`,
        `${library}/scroll-area/root`,
        `${library}/scroll-area/scrollbar`,
        `${library}/scroll-area/viewport`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/toggle-group/item`,
        `${library}/toolbar/button`,
      ]),
      'base/toggle-group/indicator',
      ...['base', 'brutalist', 'duostrap', 'shadcn'].flatMap((library) => [
        `${library}/collapsible/trigger`,
        `${library}/scroll-area/thumb`,
      ]),
      ...['base', 'brutalist', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/collapsible/content`
      ),
      ...['base', 'duostrap', 'shadcn'].map((library) => `${library}/tabs/indicator`),
      'base/switch/root',
      'base/switch/thumb',
      'base/native-file-input/root',
      ...['base', 'brutalist', 'duostrap', 'shadcn'].map((library) => `${library}/checkbox/root`),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/popover/root`
      ),
      ...commandLibraries.flatMap((library) => [
        `${library}/alert-dialog/root`,
        `${library}/dialog/root`,
        `${library}/drawer/root`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/checkbox/indicator`,
        `${library}/image/root`,
        `${library}/radio-group/indicator`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/field/description`,
        `${library}/field/label`,
        `${library}/fieldset/description`,
        `${library}/fieldset/legend`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/meter/label`,
        `${library}/progress/label`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) =>
        ['drawer', 'toast'].flatMap((family) => [
          `${library}/${family}/description`,
          `${library}/${family}/title`,
        ])
      ),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/toast/close`
      ),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/tabs/root`
      ),
      ...['base', 'duostrap', 'liquid-glass', 'shadcn'].map((library) => `${library}/select/label`),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/alert-dialog/description`,
        `${library}/alert-dialog/title`,
        `${library}/dialog/description`,
        `${library}/dialog/title`,
        `${library}/dropdown/label`,
        `${library}/popover/description`,
        `${library}/popover/title`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/tabs/content`
      ),
      ...alertDialogCommands,
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/popover/close`,
        `${library}/popover/trigger`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'shadcn'].map((library) => `${library}/tabs/list`),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass'].map(
        (library) => `${library}/tabs/trigger`
      ),
      'duostrap/collapsible/content',
      ...dialogCommands,
      ...drawerCommands,
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/async-region/root`,
        `${library}/dropdown/separator`,
        `${library}/toolbar/separator`,
        `${library}/meter/root`,
        `${library}/progress/root`,
        `${library}/hover-card/root`,
        `${library}/tooltip/group`,
        `${library}/live-region/root`,
        `${library}/separator/root`,
        `${library}/toggle-group/root`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'shadcn'].flatMap((library) => [
        `${library}/toolbar/root`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/dropdown/trigger`
      ),
      ...[
        'button/button',
        'meter/track',
        'progress/track',
        'scroll-area/thumb',
        'select/surface',
        'surface/root',
        'tabs/list',
        'toggle/toggle',
      ].map((part) => `liquid-glass/${part}`),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/calendar/previous`,
        `${library}/calendar/next`,
        `${library}/carousel/previous`,
        `${library}/carousel/next`,
        `${library}/data-table/previous`,
        `${library}/data-table/next`,
        `${library}/message-scroller/jump`,
      ]),
      'base/select/content',
      ...fieldControls,
      ...fieldRoots,
      ...codeParts,
    ],
    warns: [
      ...glassFieldFlutterWarnings,
      'base/form/root busy',
      'shadcn/form/root busy',
      ...calendarCurrent,
      'base/calendar/calendar#calendarGrid multiSelectable',
      ...['id', 'listbox', 'orientation', 'portal', 'target'].map(
        (fact) => `base/select/content ${fact}`
      ),
      'base/select/trigger combobox',
      'brutalist/select/trigger combobox',
      'brutalist/select/trigger hasPopup',
      'brutalist/select/content id',
      'brutalist/select/content orientation',
      'brutalist/select/content listbox',
      'brutalist/select/content portal',
      'brutalist/select/content target',
      'brutalist/select/item option',
      'base/field/select-trigger combobox',
      ...libraries5.map((library) => `${library}/tooltip/content tooltip`),
      'base/date-picker/date-picker#datePickerTrigger hasPopup',
      ...flutterPanels.flatMap((part) => [`${part} describedBy`, `${part} labelledBy`]),
      ...libraries5.map((library) => `${library}/hover-card/content portal`),
      'base/toast/viewport portal',
      'shadcn/toast/viewport portal',
      'base/radio-group/item focusSelf',
      'shadcn/radio-group/item focusSelf',
      ...menus.flatMap((menu) => [
        ...menuPanels.flatMap((part) =>
          ['id', 'orientation', 'portal', 'excludeAnchorTranslation'].map(
            (input) => `${menu}/${part} ${input}`
          )
        ),
        ...menuRows.map((part) => `${menu}/${part} focusSelf`),
        `${menu}/sub-trigger hasPopup`,
      ]),
      'base/context-menu/trigger hasPopup',
      'base/context-menu/group labelledBy',
      'base/context-menu/separator orientation',
      'base/context-menu/separator separator',
      ...['duostrap', 'liquid-glass'].flatMap((library) =>
        ['arrowHeight', 'arrowPadding', 'arrowWidth'].map(
          (input) => `${library}/popover/content ${input}`
        )
      ),
      'liquid-glass/popover/content arrowRadius',
      'liquid-glass/popover/content fold',
      'liquid-glass/date-picker/content fold',
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/tree/group labelledBy`,
        `${library}/tree/root tree`,
        ...['treeitem', 'level', 'posInSet', 'setSize'].map(
          (fact) => `${library}/tree/item ${fact}`
        ),
        `${library}/slider/thumb labelledBy`,
        `${library}/slider/thumb orientation`,
        `${library}/drawer/content describedBy`,
        `${library}/drawer/content labelledBy`,
        `${library}/drawer/handle orientation`,
        `${library}/drawer/handle separator`,
      ]),
      'liquid-glass/slider/thumb stretch',
      ...[
        ...fieldControls,
        ...codeFamilies.map((family) => `${family}/control`),
        'base/slider/field-thumb',
        'brutalist/slider/field-thumb',
      ].flatMap((part) =>
        ['busy', 'describedBy', 'errorMessage', 'labelledBy'].map((fact) => `${part} ${fact}`)
      ),
      ...['base', 'brutalist'].flatMap((library) =>
        ['busy', 'describedBy', 'errorMessage', 'labelledBy'].map(
          (fact) => `${library}/slider/values-root ${fact}`
        )
      ),
      ...['orientation', 'separator'].map((fact) => `shadcn/resizable/handle ${fact}`),
      ...['busy', 'labelledBy', 'describedBy', 'errorMessage'].flatMap((fact) => [
        `shadcn/slider/values-root ${fact}`,
        `shadcn/slider/field-thumb ${fact}`,
      ]),
      'shadcn/slider/field-thumb orientation',
      'shadcn/slider/values-thumb orientation',
      'shadcn/slider/values-thumb labelledBy',
      'base/resizable/handle orientation',
      'base/resizable/handle separator',
      'duostrap/resizable/handle orientation',
      'duostrap/resizable/handle separator',
      'brutalist/resizable/resizable#resizableHandle orientation',
      'brutalist/resizable/resizable#resizableHandle separator',
      'liquid-glass/resizable/handle orientation',
      'liquid-glass/resizable/handle separator',
      ...['base', 'brutalist'].flatMap((library) => [
        `${library}/slider/field-thumb orientation`,
        `${library}/slider/values-thumb labelledBy`,
        `${library}/slider/values-thumb orientation`,
      ]),
      ...numberFields.flatMap((family) => [
        `${family}/control spinbutton`,
        `${family}/input spinbutton`,
        `${family}/input labelledBy`,
      ]),
      ...['base', 'shadcn'].flatMap((library) => [
        `${library}/field/control minLength`,
        `${library}/field/textarea minLength`,
        `${library}/field/textarea wrap`,
      ]),
      'base/field/select-trigger hasPopup',
      ...['base', 'shadcn'].flatMap((library) =>
        ['atomic', 'describedBy', 'labelledBy'].map((fact) => `${library}/toast/root ${fact}`)
      ),
      'liquid-glass/tabs/indicator glass',
      'liquid-glass/toggle-group/indicator glass',
      'base/select/item option',
      ...searchGroups.map((id) => `${id} labelledBy`),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/input/root labelledBy`,
        `${library}/input/root describedBy`,
        `${library}/input/root minLength`,
        `${library}/textarea/root labelledBy`,
        `${library}/textarea/root describedBy`,
        `${library}/textarea/root minLength`,
        `${library}/textarea/root wrap`,
      ]),
      ...alertDialogTriggers.map((id) => `${id} hasPopup`),
      'base/select/trigger hasPopup',
      'liquid-glass/alert-dialog/action hoverLight',
      'liquid-glass/alert-dialog/cancel hoverLight',
      ...tooltipTriggers.map((id) => `${id} describedBy`),
      'liquid-glass/popover/trigger hasPopup',
      ...dialogTriggers.map((id) => `${id} hasPopup`),
      ...drawerTriggers.map((id) => `${id} hasPopup`),
      'liquid-glass/dialog/close hoverLight',
      'liquid-glass/drawer/close hoverLight',
      'liquid-glass/select/surface fromAnchor',
      'shadcn/input-shell/control labelledBy',
      'shadcn/input-shell/control describedBy',
      'shadcn/input-shell/control minLength',
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/meter/root labelledBy`,
        `${library}/meter/root meter`,
        `${library}/progress/root labelledBy`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/tabs/content labelledBy`,
        `${library}/async-region/root busy`,
        `${library}/dropdown/separator orientation`,
        `${library}/dropdown/separator separator`,
        `${library}/toolbar/separator orientation`,
        `${library}/toolbar/separator separator`,
        `${library}/fieldset/root describedBy`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'shadcn'].flatMap((library) => [
        `${library}/tabs/list orientation`,
        `${library}/dropdown/trigger hasPopup`,
        `${library}/popover/trigger hasPopup`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/dropdown/group labelledBy`,
        `${library}/fieldset/root labelledBy`,
      ]),
      ...['base', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/select/group labelledBy`
      ),
      ...[
        'liquid-glass/dropdown/trigger hasPopup',
        ...['laidOut', 'offsetX', 'placeDamping', 'placeResponse', 'slideX', 'stretch'].map(
          (input) => `liquid-glass/tabs/indicator ${input}`
        ),
        'liquid-glass/tabs/list orientation',
      ],
      ...['base', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/accordion/content labelledBy`
      ),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/live-region/root atomic`
      ),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/toggle-group/root orientation`,
        `${library}/separator/root orientation`,
        `${library}/separator/root separator`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'shadcn'].flatMap((library) => [
        `${library}/toolbar/root orientation`,
        `${library}/toolbar/root toolbar`,
      ]),
      'liquid-glass/toolbar/root orientation',
      'liquid-glass/toolbar/root toolbar',
    ],
  },
};
// A Web module has no contact of another part yet.
const webRejects = {};
const webTargets = {
  react: { emit: emitReact, rejects: webRejects },
  vue3: { emit: emitVue3, rejects: webRejects },
  vue2: { emit: emitVue2, rejects: webRejects },
  'web-components': { emit: emitWebComponents, rejects: webRejects },
};
const customElementLifecycle = new Set([
  'constructor',
  'connectedCallback',
  'disconnectedCallback',
  'adoptedCallback',
  'attributeChangedCallback',
  'connectedMoveCallback',
]);
/** Every public member of an emitted custom element class that takes a platform member's name. */
function shadowedPlatformMembers(code) {
  const file = ts.createSourceFile('module.ts', code, ts.ScriptTarget.ES2022, true);
  const members = [];
  const visit = (node) => {
    if (ts.isClassDeclaration(node)) {
      const extendsElement = node.heritageClauses?.some(
        (clause) =>
          clause.token === ts.SyntaxKind.ExtendsKeyword &&
          clause.types.some(
            (type) => ts.isIdentifier(type.expression) && type.expression.text === 'HTMLElement'
          )
      );
      if (extendsElement)
        for (const member of node.members) {
          const name = member.name;
          if (!name || !(ts.isIdentifier(name) || ts.isStringLiteral(name))) continue;
          const text = name.text;
          if (!htmlElementMembers().has(text) || customElementLifecycle.has(text)) continue;
          // A shadowing accessor is admitted only when it delegates to the platform member.
          const delegates =
            (ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) &&
            member.body?.getText(file).includes(`super.${text}`);
          members.push({ name: text, delegates: Boolean(delegates) });
        }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return members;
}
// Every IR-producing part needs explicit admission even when it cannot compile for shared GPUI.
// 两个显式保留内容的 Select 入口仅供 Web 使用，默认入口仍参与共享 GPUI 编译。
const sourceOnlyParts = [
  'base/select/content#webRetainedSelectContent',
  'brutalist/select/content#webRetainedSelectContent',
];

const isAuthoringSource = (source) => source.includes('@proto.ui/core/authoring');

function assertOfficialSourceRoster(produced, sharedGpui, sourceOnly) {
  const expected = [...sharedGpui, ...sourceOnly];
  assert.equal(new Set(expected).size, expected.length, 'Duplicate expected official part ID');
  assert.equal(new Set(produced).size, produced.length, 'Duplicate produced official part ID');
  assert.deepEqual(produced.toSorted(), expected.toSorted(), 'Official part roster has drifted');
}

test('official source roster guard rejects additions, removals, replacements and duplicates', () => {
  const shared = ['base/example/root', 'base/example/item'];
  const sourceOnly = ['shadcn/example/web-only'];
  const expected = [...shared, ...sourceOnly];
  const check = (parts) => assertOfficialSourceRoster(parts, shared, sourceOnly);
  assert.doesNotThrow(() => check(expected.toReversed()));
  // A new authoring part needs explicit admission. Same-count substitutions are not enough.
  assert.throws(() => check([...expected, 'base/example/other']), /Official part roster/);
  assert.throws(
    () => check([expected[0], expected[2], 'base/example/other']),
    /Official part roster/
  );
  assert.throws(() => check(expected.slice(1)), /Official part roster/);
  // Use the actual census admission predicate: removing the authoring import drops its ID.
  const oldSource = "import { defineProto } from '@proto.ui/core';";
  const nativeSource = "import { definePrototype } from '@proto.ui/core/authoring';";
  const revertedSources = expected.map((id) => ({
    id,
    source: id === shared[1] ? oldSource : nativeSource,
  }));
  assert.throws(
    () =>
      check(
        revertedSources.filter((part) => isAuthoringSource(part.source)).map((part) => part.id)
      ),
    /Official part roster/
  );
  assert.throws(() => check([...expected, expected[0]]), /Duplicate produced official part ID/);
  assert.throws(
    () => assertOfficialSourceRoster(expected, shared, [...sourceOnly, shared[0]]),
    /Duplicate expected official part ID/
  );
  assert.throws(() => assertOfficialSourceRoster(expected, shared, []), /Official part roster/);
});
const withoutIR = [
  'shadcn/style-scope/root',
  // Dynamically acquires its Rhea-only hit-region extension through
  // `hitParticipation.registerSelfRegion`; the producer has no general dynamic
  // self-region capability yet (see shadcn/src/switch/root-visual04.ts).
  'shadcn/field/switch',
  'shadcn/switch/root',
].sort();
const withUnresolvedNames = [
  'duostrap/src/form/action-visual.ts',
  'liquid-glass/src/content-action.ts',
  'shadcn/src/form/action-visual.ts',
  'shadcn/src/number-field/step-visual.ts',
  'shadcn/src/style-scope/context.ts',
];

/** The exported prototypes of a file that its default export does not already give. */
function namedPrototypes(checker, source) {
  const entries = checker.getExportsOfModule(checker.getSymbolAtLocation(source));
  const target = (entry) =>
    entry.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(entry) : entry;
  const main = entries.find((entry) => entry.name === 'default');
  const given = main && target(main);
  return entries
    .filter((entry) => {
      const declaration = entry.valueDeclaration;
      return (
        entry !== main &&
        target(entry) !== given &&
        declaration?.getSourceFile() === source &&
        ts.isVariableDeclaration(declaration) &&
        declaration.initializer &&
        ts.isCallExpression(declaration.initializer) &&
        declaration.initializer.expression.getText() === 'definePrototype'
      );
    })
    .map((entry) => entry.name);
}

test('official parts compile and type-check, or carry a source-bound diagnostic', async (t) => {
  const sources = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) =>
    readdirSync(path.join(prototypes, library, 'src'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.proto.ts'))
      .map((entry) => path.join(entry.parentPath, entry.name))
      .filter((file) => isAuthoringSource(readFileSync(file, 'utf8')))
  );
  const program = createProtoProgram({
    rootNames: sources,
    project: path.join(root, 'tsconfig.json'),
  });
  const unresolved = analyzeProtoProgram(program).diagnostics.map(({ location, code, message }) => {
    assert.ok(location, `Diagnostic without a source location: ${code} ${message}`);
    const file = path.relative(prototypes, location.file).replaceAll(path.sep, '/');
    if (!withUnresolvedNames.includes(file))
      t.diagnostic(`${file}:${location.line} ${code} ${message}`);
    return file;
  });
  assert.deepEqual([...new Set(unresolved)].sort(), withUnresolvedNames);
  // Hook-only modules participate in source analysis and produce no component IR.
  const checker = program.getTypeChecker();
  const files = sources.filter((fileName) => {
    const source = program.getSourceFile(fileName);
    const module = checker.getSymbolAtLocation(source);
    assert.ok(module, fileName);
    if (checker.getExportsOfModule(module).some((entry) => entry.name === 'default')) return true;
    const declarations = new Set();
    const visit = (node) => {
      if (ts.isCallExpression(node)) {
        let symbol = checker.getSymbolAtLocation(node.expression);
        if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
        if (symbol) declarations.add(symbol.name);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    assert.ok(declarations.has('defineAsHook'), `Missing default part or hook in ${fileName}`);
    assert.ok(!declarations.has('definePrototype'), `Missing default prototype in ${fileName}`);
    return false;
  });
  const components = new Map();
  const producedParts = [];
  const withoutComponent = [];
  for (const fileName of files) {
    const id = path
      .relative(prototypes, fileName)
      .replaceAll(path.sep, '/')
      .replace('/src/', '/')
      .replace('.proto.ts', '');
    // The default export of a file, and its named prototypes as `file#name`.
    for (const exportName of [
      undefined,
      ...namedPrototypes(checker, program.getSourceFile(fileName)),
    ]) {
      const part = exportName ? `${id}#${exportName}` : id;
      const produced = produceComponentIR(program, { fileName, exportName, publicName: 'Part' });
      if (produced.status === 'produced') {
        assert.deepEqual(produced.diagnostics, [], part);
        producedParts.push(part);
        components.set(part, produced.component);
      } else withoutComponent.push(part);
    }
  }
  assert.deepEqual(withoutComponent.sort(), withoutIR);
  // Assert the complete source census before selecting or emitting any target. A part that
  // stops importing the authoring entry would otherwise silently disappear from its lists.
  assertOfficialSourceRoster(
    producedParts,
    targets['gpui with shared modules'].compiles,
    sourceOnlyParts
  );
  const tabs = components.get('base/tabs/root').families.find((f) => f.debugName === 'base-tabs');
  const { min, max } = tabs.roles.find((role) => role.name === 'root').cardinality;
  assert.deepEqual([min, max], [1, 1]);
  assert.ok(
    tabs.relations.some((r) => r.kind === 'contains' && r.parent === 'root' && r.child === 'list')
  );
  for (const [target, { emit, compiles, warns, rejects }] of Object.entries({
    ...targets,
    ...webTargets,
  }))
    await t.test(target, (t) => {
      const modules = new Map();
      const rejected = {};
      const warned = [];
      for (const [id, component] of components) {
        try {
          const code = emit(component, ({ message }) =>
            warned.push(`${id} ${message.match(/without its (?:accessible )?(\w+)/)[1]}`)
          );
          assert.ok(code.length > 0, id);
          if (target === 'flutter' && component.capabilities.some((cap) => cap.kind === 'motion'))
            assert.match(code, /ProtoRootMotion\(/, id);
          // The custom element keeps every platform member: a public member that takes a
          // platform name exists only where it delegates to that member.
          if (target === 'web-components')
            for (const { name, delegates } of shadowedPlatformMembers(code))
              assert.ok(delegates, `${id} shadows the platform member ${name}`);
          modules.set(id, code);
        } catch (error) {
          assert.ok(error instanceof ComponentIRDiagnostic, `${id}: ${error}`);
          assert.equal(error.category, 'backend-missing', id);
          assert.ok(error.source?.file, `${id} names its source`);
          (rejected[error.code] ??= []).push(id);
        }
      }
      t.diagnostic(`${modules.size} of ${components.size} parts`);
      if (compiles) {
        assert.deepEqual([...modules.keys()].sort(), compiles.toSorted());
        assert.deepEqual(warned.sort(), (warns ?? []).toSorted());
        const input = modules.get('liquid-glass/input/root');
        const surface = modules.get('liquid-glass/surface/root');
        if (target === 'flutter') {
          assert.match(
            input,
            /return ProtoGlass\([\s\S]*?child: TextField\(\s*controller: _textCtrl/
          );
          assert.match(input, /puiGlassMatches\.length != 1/);
          assert.match(surface, /ProtoGlass\(/);
          assert.match(surface, /puiGlassMatches\.length != 1/);
        } else {
          assert.match(input, /text_control_a11y\(\s*p::glass::glass\(/);
          assert.match(input, /self\.text_control\.element\(&self\.focus_handle\)/);
          assert.match(surface, /p::glass::glass\(/);
        }
        return;
      }
      for (const ids of [...Object.values(rejected), ...Object.values(rejects)]) ids.sort();
      assert.deepEqual(rejected, rejects);
      // The four Web targets keep the material of the Liquid Glass roots that ask for it: the
      // candidate and its in-app backdrop slot reach the module, on a host-owned text root too.
      for (const id of ['liquid-glass/input/root', 'liquid-glass/surface/root'])
        for (const fact of [/intent:\s*"liquid-glass"/, /kind:\s*"in-app-backdrop"/])
          assert.match(modules.get(id), fact, `${id}, ${target}`);
      typecheckNativeModule([...modules.values()], target);
    });
});

test('GPUI official Base Checkbox reads its press.commit facts from ClickEvent', () => {
  const fileName = path.join(prototypes, 'base/src/checkbox/root.proto.ts');
  const program = createProtoProgram({
    rootNames: [fileName],
    project: path.join(root, 'tsconfig.json'),
  });
  const produced = produceComponentIR(program, { fileName, publicName: 'Checkbox' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const rust = emitGpui(produced.component);
  assert.match(rust, /ev: &g::ClickEvent/);
  assert.match(rust, /p::press_commit_facts\(ev\)/);
  assert.match(rust, /key: __pui_press_0\.key/);
  assert.doesNotMatch(rust, /key: ""/);
});
