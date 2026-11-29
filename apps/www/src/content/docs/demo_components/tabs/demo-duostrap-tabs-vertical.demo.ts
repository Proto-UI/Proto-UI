export default {
  type: 'demo',
  root: {
    kind: 'proto',
    prototypeId: 'duostrap-tabs-root',
    className: 'w-[460px] max-w-full',
    props: { defaultValue: 'account', orientation: 'vertical' },
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-tabs-list',
        children: [
          {
            kind: 'proto',
            prototypeId: 'duostrap-tabs-trigger',
            props: { value: 'account' },
            children: ['Account'],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-tabs-trigger',
            props: { value: 'password' },
            children: ['Password'],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-tabs-trigger',
            props: { value: 'notifications' },
            children: ['Notifications'],
          },
        ],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-tabs-content',
        props: { value: 'account' },
        children: [
          'Classic Duostrap left-aligned tabs (.tabs-left) with left-rounded active borders.',
        ],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-tabs-content',
        props: { value: 'password' },
        children: ['Update your credentials and configure session timeout rules.'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-tabs-content',
        props: { value: 'notifications' },
        children: ['Choose digest frequency and alert delivery channels.'],
      },
    ],
  },
};
