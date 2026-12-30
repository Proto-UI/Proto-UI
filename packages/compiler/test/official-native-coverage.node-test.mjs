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
const checkboxGroupParts = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap(
  (library) => [`${library}/checkbox-group/all`, `${library}/checkbox-group/item`]
);
const numberFieldSteps = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap(
  (library) => [`${library}/number-field/decrement`, `${library}/number-field/increment`]
);
const searchButtons = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap(
  (library) => [
    `${library}/autocomplete/trigger`,
    `${library}/combobox/trigger`,
    `${library}/combobox/chip-remove`,
  ]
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
const gpui = [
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
  'base/scroll-area/root',
  'base/scroll-area/scrollbar',
  'base/scroll-area/thumb',
  'base/native-file-input/root',
  'base/separator/root',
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
const fieldLabels = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
  (library) => `${library}/field/label`
);
const targets = {
  gpui: {
    emit: (component, onWarning) => emitGpui(component, { onWarning }),
    warns: [
      'liquid-glass/alert-dialog/action motion',
      'liquid-glass/alert-dialog/cancel motion',
      'liquid-glass/alert-dialog/trigger motion',
      'liquid-glass/autocomplete/trigger motion',
      'liquid-glass/button/button motion',
      'liquid-glass/combobox/trigger motion',
      'liquid-glass/dialog/close motion',
      'liquid-glass/dialog/trigger motion',
      'liquid-glass/drawer/close motion',
      'liquid-glass/drawer/trigger motion',
      'liquid-glass/dropdown/trigger motion',
      'liquid-glass/form/reset motion',
      'liquid-glass/form/submit motion',
      'liquid-glass/popover/trigger motion',
      'liquid-glass/select/surface motion',
      'liquid-glass/slider/thumb motion',
      'liquid-glass/switch/thumb motion',
      'liquid-glass/tabs/indicator motion',
      'liquid-glass/tabs/list motion',
      'liquid-glass/toggle/toggle motion',
      'liquid-glass/toggle-group/indicator motion',
      'liquid-glass/toolbar/root motion',
    ],
    compiles: gpui,
    rejects: {
      'host-lowering': [
        'shadcn/select/surface',
        'shadcn/tabs/trigger',
        ...fieldLabels,
        'base/scroll-area/viewport',
        'shadcn/scroll-area/viewport',
        ...alertDialogCommands,
        ...checkboxGroupParts,
        ...searchButtons,
        ...searchGroups,
        ...dialogCommands,
        ...drawerCommands,
        ...tooltipTriggers,
        'liquid-glass/popover/close',
        'liquid-glass/popover/trigger',
        ...numberFieldSteps,
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/tabs/list`
        ),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/toggle-group/root`
        ),
        ...['base', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/tabs/indicator`
        ),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/accordion/root`
        ),
        ...['base', 'brutalist', 'duostrap', 'shadcn'].flatMap((library) => [
          `${library}/accordion/item`,
          `${library}/accordion/trigger`,
        ]),
        ...['content', 'item', 'trigger'].map((part) => `liquid-glass/accordion/${part}`),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
          `${library}/toast/action`,
          `${library}/toast/close`,
        ]),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
          `${library}/calendar/previous`,
          `${library}/calendar/next`,
          `${library}/carousel/previous`,
          `${library}/carousel/next`,
          `${library}/data-table/previous`,
          `${library}/data-table/next`,
          `${library}/message-scroller/jump`,
        ]),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
          `${library}/hover-card/root`,
          `${library}/hover-card/content`,
          `${library}/hover-card/trigger`,
          `${library}/tooltip/group`,
          `${library}/tooltip/root`,
        ]),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/slider/root`
        ),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/slider/track`
        ),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/slider/thumb`
        ),
      ],
    },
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
    warns: [
      'liquid-glass/alert-dialog/action motion',
      'liquid-glass/alert-dialog/cancel motion',
      'liquid-glass/alert-dialog/trigger motion',
      'liquid-glass/autocomplete/trigger motion',
      'liquid-glass/button/button motion',
      'liquid-glass/combobox/trigger motion',
      'liquid-glass/dialog/close motion',
      'liquid-glass/dialog/trigger motion',
      'liquid-glass/drawer/close motion',
      'liquid-glass/drawer/trigger motion',
      'liquid-glass/dropdown/trigger motion',
      'liquid-glass/form/reset motion',
      'liquid-glass/form/submit motion',
      'liquid-glass/popover/trigger motion',
      'liquid-glass/select/surface motion',
      'liquid-glass/slider/thumb motion',
      'liquid-glass/switch/thumb motion',
      'liquid-glass/tabs/indicator motion',
      'liquid-glass/tabs/list motion',
      'liquid-glass/toggle/toggle motion',
      'liquid-glass/toggle-group/indicator motion',
      'liquid-glass/toolbar/root motion',
    ],
    rejects: {
      'host-lowering': [
        'shadcn/select/surface',
        'shadcn/tabs/trigger',
        ...fieldLabels,
        'base/scroll-area/viewport',
        'shadcn/scroll-area/viewport',
        ...alertDialogCommands,
        ...checkboxGroupParts,
        ...searchButtons,
        ...searchGroups,
        ...dialogCommands,
        ...drawerCommands,
        ...tooltipTriggers,
        'liquid-glass/popover/close',
        'liquid-glass/popover/trigger',
        ...numberFieldSteps,
        // The List asks the root for the tab that it was let go on.
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/tabs/list`
        ),
        ...['base', 'brutalist', 'duostrap', 'shadcn'].flatMap((library) => [
          `${library}/accordion/item`,
          `${library}/accordion/trigger`,
        ]),
        ...['content', 'item', 'trigger'].map((part) => `liquid-glass/accordion/${part}`),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
          `${library}/toast/action`,
          `${library}/toast/close`,
        ]),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
          `${library}/calendar/previous`,
          `${library}/calendar/next`,
          `${library}/carousel/previous`,
          `${library}/carousel/next`,
          `${library}/data-table/previous`,
          `${library}/data-table/next`,
          `${library}/message-scroller/jump`,
        ]),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
          `${library}/hover-card/content`,
          `${library}/hover-card/trigger`,
          `${library}/tooltip/root`,
        ]),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/slider/track`
        ),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/slider/thumb`
        ),
      ],
    },
    compiles: [
      ...gpui,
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
        `${library}/toggle-group/root`,
        `${library}/toolbar/root`,
        `${library}/tooltip/group`,
        `${library}/toolbar/separator`,
      ]),
      ...['base', 'duostrap', 'liquid-glass', 'shadcn'].map((library) => `${library}/select/group`),
      'duostrap/collapsible/content',
      'base/toggle-group/indicator',
      ...['base', 'duostrap', 'shadcn'].map((library) => `${library}/tabs/indicator`),
    ],
  },
  flutter: {
    emit: (component, onWarning) => emitFlutter(component, { onWarning }),
    rejects: {
      'host-lowering': [
        'shadcn/select/surface',
        'shadcn/tabs/trigger',
        ...fieldLabels,
        'base/scroll-area/viewport',
        'shadcn/scroll-area/viewport',
        ...searchButtons,
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/toast/action`
        ),
        ...tooltipTriggers,
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
          `${library}/hover-card/content`,
          `${library}/hover-card/trigger`,
          `${library}/tooltip/root`,
        ]),
        ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
          (library) => `${library}/slider/thumb`
        ),
        'liquid-glass/slider/track',
        'shadcn/slider/track',
      ],
    },
    compiles: [
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/tree/group`,
        `${library}/tree/toggle`,
      ]),
      ...searchGroups,
      ...both,
      ...checkboxGroupParts,
      ...numberFieldSteps,
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/slider/root`,
        `${library}/slider/label`,
        `${library}/slider/indicator`,
        `${library}/slider/value`,
      ]),
      ...['base', 'brutalist', 'duostrap'].map((library) => `${library}/slider/track`),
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
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/checkbox/indicator`,
        `${library}/image/root`,
        `${library}/radio-group/indicator`,
      ]),
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) => [
        `${library}/field/description`,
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
    ],
    warns: [
      ...['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].map(
        (library) => `${library}/tree/group labelledBy`
      ),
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
        'liquid-glass/tabs/indicator stretch',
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
const webTargets = {
  react: { emit: emitReact, rejects: {} },
  vue3: { emit: emitVue3, rejects: {} },
  vue2: { emit: emitVue2, rejects: {} },
  'web-components': { emit: emitWebComponents, rejects: {} },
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
/** 已生成 IR 的入口数。所有未生成 IR 的入口另按名称核对。 */
const partCount = 740;
// 这些入口的闭包仍含同步 Adapter 逻辑。一个 source-invalid 会阻止同一
// Program 中所有入口生成 IR，因此逐个编译并核对诊断确实来自各自闭包。
const mixedEntries = [
  'base/dialog/content',
  'base/dialog/overlay',
  'base/dialog/root',
  'base/drawer/content',
  'base/drawer/handle',
  'base/drawer/overlay',
  'base/drawer/root',
];
const withoutIR = [
  ...mixedEntries,
  'base/drawer/accepted-side', // 只导出 hook，没有默认 Prototype。
  'liquid-glass/held-bar',
  'liquid-glass/held-panel',
  'shadcn/style-scope/root',
  // Dynamically acquires its Rhea-only hit-region extension through
  // `hitParticipation.registerSelfRegion`; the producer has no general dynamic
  // self-region capability yet (see shadcn/src/switch/root-visual04.ts).
  'shadcn/switch/root',
].sort();
const withUnresolvedNames = [
  'duostrap/src/form/action-visual.ts',
  'liquid-glass/src/content-action.ts',
  'shadcn/src/form/action-visual.ts',
  'shadcn/src/number-field/step-visual.ts',
  'shadcn/src/style-scope/context.ts',
];

test('official parts compile and type-check, or carry a source-bound diagnostic', async (t) => {
  const files = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) =>
    readdirSync(path.join(prototypes, library, 'src'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.proto.ts'))
      .map((entry) => path.join(entry.parentPath, entry.name))
      .filter((file) => readFileSync(file, 'utf8').includes('@proto.ui/core/authoring'))
  );
  const partId = (fileName) =>
    path
      .relative(prototypes, fileName)
      .replaceAll(path.sep, '/')
      .replace('/src/', '/')
      .replace('.proto.ts', '');
  const project = path.join(root, 'tsconfig.json');
  const program = createProtoProgram({
    rootNames: files.filter((file) => !mixedEntries.includes(partId(file))),
    project,
  });
  const unresolved = analyzeProtoProgram(program).diagnostics.map(({ location, code, message }) => {
    assert.ok(location, `Diagnostic without a source location: ${code} ${message}`);
    const file = path.relative(prototypes, location.file).replaceAll(path.sep, '/');
    if (!withUnresolvedNames.includes(file))
      t.diagnostic(`${file}:${location.line} ${code} ${message}`);
    return file;
  });
  assert.deepEqual([...new Set(unresolved)].sort(), withUnresolvedNames);
  const components = new Map();
  const withoutComponent = [];
  for (const fileName of files) {
    const id = partId(fileName);
    const entryProgram = mixedEntries.includes(id)
      ? createProtoProgram({ rootNames: [fileName], project })
      : program;
    if (entryProgram !== program) {
      const { sourceClosure, diagnostics } = analyzeProtoProgram(entryProgram);
      assert.equal(sourceClosure.complete, true, id);
      const sources = new Set(sourceClosure.files.map((source) => source.path));
      for (const { location, code, message } of diagnostics) {
        assert.ok(sources.has(location?.file), `${id}: ${code} ${message}`);
      }
      assert.ok(!diagnostics.some((d) => d.ruleId === 'proto/typescript-syntax'), id);
    }
    const produced = produceComponentIR(entryProgram, { fileName, publicName: 'Part' });
    if (produced.status === 'produced') {
      assert.deepEqual(produced.diagnostics, [], id);
      components.set(id, produced.component);
    } else {
      assert.ok(produced.diagnostics.length > 0, id);
      for (const diagnostic of produced.diagnostics) {
        assert.ok(diagnostic.location, `${id}: ${diagnostic.message}`);
      }
      withoutComponent.push(id);
    }
  }
  assert.deepEqual(withoutComponent.sort(), withoutIR);
  // A part that stops importing the authoring entry would leave the lists without a failure.
  assert.equal(components.size, partCount);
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
        for (const [code, ids] of Object.entries(rejects ?? {}))
          for (const id of ids) assert.ok((rejected[code] ?? []).includes(id), `${id}: ${code}`);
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
