export default {
  'type': 'demo',
  'root': {
    'kind': 'proto',
    'prototypeId': 'duostrap-dropdown-root',
    'children': [
      {
        'kind': 'proto',
        'prototypeId': 'duostrap-dropdown-trigger',
        'children': ['Open'],
      },
      {
        'kind': 'proto',
        'prototypeId': 'duostrap-dropdown-content',
        'props': {
          'align': 'start',
        },
        'children': [
          {
            'kind': 'proto',
            'prototypeId': 'duostrap-dropdown-group',
            'children': [
              {
                'kind': 'proto',
                'prototypeId': 'duostrap-dropdown-label',
                'children': ['My Account'],
              },
              {
                'kind': 'proto',
                'prototypeId': 'duostrap-dropdown-item',
                'props': {
                  'value': 'profile',
                  'textValue': 'Profile',
                },
                'children': [
                  'Profile',
                  {
                    'kind': 'proto',
                    'prototypeId': 'duostrap-dropdown-shortcut',
                    'children': ['⇧⌘P'],
                  },
                ],
              },
              {
                'kind': 'proto',
                'prototypeId': 'duostrap-dropdown-item',
                'props': {
                  'value': 'billing',
                  'textValue': 'Billing',
                },
                'children': [
                  'Billing',
                  {
                    'kind': 'proto',
                    'prototypeId': 'duostrap-dropdown-shortcut',
                    'children': ['⌘B'],
                  },
                ],
              },
              {
                'kind': 'proto',
                'prototypeId': 'duostrap-dropdown-item',
                'props': {
                  'value': 'settings',
                  'textValue': 'Settings',
                },
                'children': [
                  'Settings',
                  {
                    'kind': 'proto',
                    'prototypeId': 'duostrap-dropdown-shortcut',
                    'children': ['⌘S'],
                  },
                ],
              },
            ],
          },
          {
            'kind': 'proto',
            'prototypeId': 'duostrap-dropdown-separator',
          },
          {
            'kind': 'proto',
            'prototypeId': 'duostrap-dropdown-group',
            'props': {
              'a11yLabel': 'Team actions',
            },
            'children': [
              {
                'kind': 'proto',
                'prototypeId': 'duostrap-dropdown-item',
                'props': {
                  'value': 'team',
                  'textValue': 'Team',
                },
                'children': ['Team'],
              },
              {
                'kind': 'proto',
                'prototypeId': 'duostrap-dropdown-item',
                'props': {
                  'value': 'new-team',
                  'textValue': 'New Team',
                },
                'children': [
                  'New Team',
                  {
                    'kind': 'proto',
                    'prototypeId': 'duostrap-dropdown-shortcut',
                    'children': ['⌘+T'],
                  },
                ],
              },
            ],
          },
          {
            'kind': 'proto',
            'prototypeId': 'duostrap-dropdown-separator',
          },
          {
            'kind': 'proto',
            'prototypeId': 'duostrap-dropdown-group',
            'props': {
              'a11yLabel': 'Resources',
            },
            'children': [
              {
                'kind': 'proto',
                'prototypeId': 'duostrap-dropdown-item',
                'props': {
                  'value': 'github',
                  'textValue': 'GitHub',
                },
                'children': ['GitHub'],
              },
              {
                'kind': 'proto',
                'prototypeId': 'duostrap-dropdown-item',
                'props': {
                  'value': 'support',
                  'textValue': 'Support',
                },
                'children': ['Support'],
              },
              {
                'kind': 'proto',
                'prototypeId': 'duostrap-dropdown-item',
                'props': {
                  'value': 'api',
                  'textValue': 'API',
                  'disabled': true,
                },
                'children': ['API'],
              },
            ],
          },
          {
            'kind': 'proto',
            'prototypeId': 'duostrap-dropdown-separator',
          },
          {
            'kind': 'proto',
            'prototypeId': 'duostrap-dropdown-item',
            'props': {
              'value': 'logout',
              'textValue': 'Log out',
            },
            'children': [
              'Log out',
              {
                'kind': 'proto',
                'prototypeId': 'duostrap-dropdown-shortcut',
                'children': ['⇧⌘Q'],
              },
            ],
          },
        ],
        'surfaceStyle': 'w-40',
      },
    ],
  },
};
