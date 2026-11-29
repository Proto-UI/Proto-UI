import { duostrapActionAppearance } from '@proto.ui/prototypes-duostrap/surface';
import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

const secondaryButton = duostrapActionAppearance({ emphasis: 'secondary' });

const demo: DemoSpec = {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex min-w-0 items-start p-4',
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-dialog-root',
        ref: 'root',
        props: { a11yLabel: 'No close button' },
        children: [
          {
            kind: 'proto',
            prototypeId: 'duostrap-dialog-trigger',
            ref: 'trigger',
            children: ['No Close Button'],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-dialog-mask',
            ref: 'mask',
            previewTheme: 'portal',
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-dialog-content',
            ref: 'content',
            previewTheme: 'portal',
            children: [
              {
                kind: 'proto',
                prototypeId: 'duostrap-dialog-header',
                ref: 'header',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'duostrap-dialog-title',
                    ref: 'title',
                    children: ['No Close Button'],
                  },
                ],
              },
              {
                kind: 'box',
                className: 'px-[15px] py-[15px]',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'duostrap-dialog-description',
                    ref: 'description',
                    children: [
                      'This modal omits the top-right close icon and delegates dismissal to Escape, backdrop click, or the footer button.',
                    ],
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'duostrap-dialog-footer',
                ref: 'footer',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'duostrap-dialog-close',
                    ref: 'close',
                    surfaceStyle: { display: 'inline-flex' },
                    children: [
                      {
                        kind: 'proto',
                        prototypeId: 'duostrap-surface-root',
                        ref: 'closeAppearance',
                        props: { ...secondaryButton.surface },
                        surfaceStyle: { ...secondaryButton.layout, pointerEvents: 'none' },
                        children: [
                          {
                            kind: 'proto',
                            prototypeId: 'duostrap-text-root',
                            ref: 'closeLabel',
                            props: { ...secondaryButton.text },
                            children: ['Close'],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
};

export default demo;
