import { shadcnButton } from '@proto.ui/prototypes-shadcn/button';
import { brutalistButton } from '@proto.ui/prototypes-brutalist/button';
import { duostrapButton } from '@proto.ui/prototypes-duostrap/button';
import { liquidGlassButton } from '@proto.ui/prototypes-liquid-glass/button';
import { createStyleSnapshotter } from './snapshot-prototype-style';

import { headerButtonProps } from './site-header-control-recipes';

export const snapshotStartupStyle = createStyleSnapshotter(
  {
    'shadcn-button': shadcnButton,
    'brutalist-button': brutalistButton,
    'duostrap-button': duostrapButton,
    'liquid-glass-button': liquidGlassButton,
  },
  ['shadcn-button', 'brutalist-button', 'duostrap-button', 'liquid-glass-button']
);

export const startupButtonProps = headerButtonProps;
