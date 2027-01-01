import type { DemoChild } from '../../../../components/PrototypePreviewer/demo-types';

const tabs = [
  { value: 'favorites', label: 'Favorites', icon: 'star', text: 'Places you marked.' },
  { value: 'calendar', label: 'Calendar', icon: 'calendar', text: 'Nothing planned today.' },
  { value: 'search', label: 'Search', icon: 'search', text: 'Find a place by its name.' },
];

const trigger = ({ value, label, icon }: (typeof tabs)[number]): DemoChild => ({
  kind: 'proto',
  prototypeId: 'liquid-glass-tabs-trigger',
  props: { value },
  children: [
    {
      kind: 'proto',
      prototypeId: `lucide-${icon}-icon`,
      props: { size: 25 },
    },
    label,
  ],
});

const content = ({ value, text }: (typeof tabs)[number]): DemoChild => ({
  kind: 'proto',
  prototypeId: 'liquid-glass-tabs-content',
  props: { value },
  children: [text],
});

export default {
  type: 'demo',
  root: {
    kind: 'proto',
    prototypeId: 'liquid-glass-tabs-root',
    className: 'flex flex-col items-center gap-6 font-sans text-sm text-foreground',
    props: { defaultValue: 'favorites' },
    children: [
      ...tabs.map(content),
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-tabs-list',
        props: { variant: 'bar', a11yLabel: 'Sections' },
        children: [
          { kind: 'proto', prototypeId: 'liquid-glass-tabs-indicator', children: [] },
          ...tabs.map(trigger),
        ],
      },
    ],
  },
};
