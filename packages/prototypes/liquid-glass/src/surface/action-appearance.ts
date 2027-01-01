import type { TextRootProps } from '@proto.ui/prototypes-base/text';
import type { SurfaceRootProps } from './root.proto';

export interface LiquidGlassActionAppearanceOptions {
  emphasis?: 'primary' | 'secondary' | 'minimal';
  hovered?: boolean;
  pressed?: boolean;
  focusVisible?: boolean;
}

/** The look of a Button for a native link. It installs no event, focus or activation. */
export function liquidGlassActionAppearance(options: LiquidGlassActionAppearanceOptions = {}): {
  surface: SurfaceRootProps;
  text: TextRootProps;
  layout: Readonly<Record<string, string>>;
} {
  const { emphasis = 'primary', hovered = false, pressed = false, focusVisible = false } = options;
  return {
    surface: {
      variant:
        emphasis === 'primary' ? 'solid' : emphasis === 'secondary' ? 'secondary' : 'transparent',
      radius: 'full',
      border: 'none',
      elevation: 'none',
      hovered,
      pressed,
      focusVisible,
      current: false,
    },
    text: {
      size: 'base',
      tone: 'inherit',
      weight: 'normal',
      font: 'body',
      leading: 'size',
      decoration: 'none',
    },
    layout: {
      display: 'inline-flex',
      boxSizing: 'border-box',
      flexShrink: '0',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '0.375rem',
      minHeight: '2.75rem',
      padding: '0.375rem 1.25rem',
    },
  };
}
