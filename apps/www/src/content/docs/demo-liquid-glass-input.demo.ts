import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
import { groupCard, groupedPage } from './demo_components/liquid-glass/grouped-page.shared';

export default {
  type: 'demo',
  root: groupedPage(
    [
      groupCard([
        {
          kind: 'box',
          className: 'grid min-w-0 gap-4',
          children: [
            {
              kind: 'box',
              className: 'grid min-w-0 gap-2',
              children: [
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-label-root',
                  associations: { controlLabel: 'lg-input-editable' },
                  children: ['Display name'],
                },
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-input-root',
                  associations: { controlLabel: 'lg-input-editable' },
                  props: {
                    defaultValue: 'Jordan Lee',
                    placeholder: 'Enter your display name',
                  },
                },
              ],
            },
            {
              kind: 'box',
              className: 'grid min-w-0 gap-2',
              children: [
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-label-root',
                  associations: { controlLabel: 'lg-input-disabled' },
                  children: ['Account email'],
                },
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-input-root',
                  associations: { controlLabel: 'lg-input-disabled' },
                  props: {
                    defaultValue: 'jordan@example.com',
                    inputMode: 'email',
                    disabled: true,
                  },
                },
              ],
            },
            {
              kind: 'box',
              className: 'grid min-w-0 gap-2',
              children: [
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-label-root',
                  associations: { controlLabel: 'lg-input-readonly' },
                  children: ['Workspace URL'],
                },
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-input-root',
                  associations: { controlLabel: 'lg-input-readonly' },
                  props: {
                    defaultValue: 'https://app.example.com/acme',
                    inputMode: 'url',
                    readOnly: true,
                  },
                },
              ],
            },
          ],
        },
      ]),
    ],
    'max-w-md'
  ),
} satisfies DemoSpec;
