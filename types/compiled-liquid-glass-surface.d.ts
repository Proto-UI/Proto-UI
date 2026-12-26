declare module 'virtual:proto-ui/wc/liquid-glass-surface-root' {
  type SurfaceInputs = import('@proto.ui/prototypes-liquid-glass/surface').SurfaceRootProps & {
    preferenceSource?: import('@proto.ui/compiler/support/preferences').WebPreferenceSource;
    materialProvider?: import('@proto.ui/compiler/support/material').MaterialHostProvider;
  };
  export const LiquidGlassSurfaceRoot: new () => HTMLElement &
    SurfaceInputs & {
      setProps(props: SurfaceInputs): void;
    };
}
