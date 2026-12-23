import { describe, expect, it } from 'vitest';
import { prototypeModules } from '../../../apps/www/src/components/PrototypePreviewer/prototype-modules';
import { WORKSPACE_DELIVERY_COMPONENT_ENTRIES } from '../src/registry/workspace-delivery-entries';
import { COMPONENT_REGISTRY } from '../src/registry/components';
import * as baseCalendar from '../../prototypes/base/src/calendar';
import * as shadcnCalendar from '../../prototypes/shadcn/src/calendar';
import * as brutalistCalendar from '../../prototypes/brutalist/src/calendar';
import * as bootstrapCalendar from '../../prototypes/duostrap/src/calendar';
import * as liquidCalendar from '../../prototypes/liquid-glass/src/calendar';
import * as baseDropdown from '../../prototypes/base/src/dropdown';
import * as shadcnDropdown from '../../prototypes/shadcn/src/dropdown';
import * as brutalistDropdown from '../../prototypes/brutalist/src/dropdown';
import * as bootstrapDropdown from '../../prototypes/duostrap/src/dropdown';
import * as liquidDropdown from '../../prototypes/liquid-glass/src/dropdown';

const families: [string, Record<string, unknown>, Record<string, unknown>][] = [
  ['base', baseCalendar, baseDropdown],
  ['shadcn', shadcnCalendar, shadcnDropdown],
  ['brutalist', brutalistCalendar, brutalistDropdown],
  ['duostrap', bootstrapCalendar, bootstrapDropdown],
  ['liquid-glass', liquidCalendar, liquidDropdown],
];

describe('delivery quality entries preserve actual atom identities and admission boundaries', () => {
  it.each(families)(
    '%s wires genuine Calendar and Dropdown parts',
    (family, calendar, dropdown) => {
      const calendarEntry = WORKSPACE_DELIVERY_COMPONENT_ENTRIES[`${family}-calendar`];
      const passiveOnly = ['base', 'shadcn', 'brutalist'].includes(family);
      const dropdownId = `${family}-dropdown${passiveOnly ? '-composition' : ''}`;
      const dropdownEntry = WORKSPACE_DELIVERY_COMPONENT_ENTRIES[dropdownId];
      for (const [entry, module, names] of [
        [calendarEntry, calendar, ['calendarCaption', 'calendarWeekdays', 'calendarWeekday']],
        [
          dropdownEntry,
          dropdown,
          passiveOnly
            ? ['dropdownGroup', 'dropdownLabel', 'dropdownSeparator', 'dropdownShortcut']
            : [
                'dropdownGroup',
                'dropdownLabel',
                'dropdownSeparator',
                'dropdownShortcut',
                'dropdownRoot',
                'dropdownTrigger',
                'dropdownContent',
                'dropdownItem',
              ],
        ],
      ] as const) {
        expect(entry?.sourceOnly).toBe(true);
        for (const name of names) {
          const atom = entry?.items.find((item) => item.prototypeImport === name);
          expect(atom).toBeDefined();
          const prototype = module[name];
          if (!prototype || typeof prototype !== 'object' || !('name' in prototype)) {
            throw new Error(`Missing actual prototype ${family}/${name}`);
          }
          expect(`proto-ui-${prototype.name}`).toBe(atom?.elementName);
          expect(Object.hasOwn(prototypeModules, String(prototype.name))).toBe(true);
          expect(typeof prototypeModules[String(prototype.name)]).toBe('function');
        }
      }
      expect(COMPONENT_REGISTRY[dropdownId]).toBeUndefined();
      if (passiveOnly) {
        expect(COMPONENT_REGISTRY[`${family}-dropdown`]?.items).toHaveLength(4);
      }
    }
  );
});
