export default {
  type: 'demo',
  root: {
    kind: 'proto',
    prototypeId: 'duostrap-tabs-root',
    className: 'w-[420px] max-w-full',
    props: { defaultValue: 'overview' },
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-tabs-list',
        props: { appearance: 'underline' },
        children: [
          {
            kind: 'proto',
            prototypeId: 'duostrap-tabs-trigger',
            props: { value: 'overview', appearance: 'underline' },
            children: ['Overview'],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-tabs-trigger',
            props: { value: 'analytics', appearance: 'underline' },
            children: ['Analytics'],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-tabs-trigger',
            props: { value: 'reports', appearance: 'underline' },
            children: ['Reports'],
          },
        ],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-tabs-content',
        props: { value: 'overview' },
        children: [
          'Lightweight underline tabs retaining Duostrap typography and focus outlines.',
        ],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-tabs-content',
        props: { value: 'analytics' },
        children: ['Monitor page views, bounce rates, and weekly referral sources.'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-tabs-content',
        props: { value: 'reports' },
        children: ['Export monthly snapshots in CSV or JSON format.'],
      },
    ],
  },
};
