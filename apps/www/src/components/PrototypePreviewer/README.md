# PrototypePreviewer

Interactive documentation previewer that renders Proto UI prototypes across all four Web Adapters (`wc`, `react`, `vue`, `vue2`) with lazy runtime loading and syntax-highlighted code panels.

## Files

- `PrototypePreviewer.astro`: SSR shell and code panel wrapper embedded in MDX pages.
- `previewer-client.ts` & `projected-previewer-client.ts`: Client-side runtime switcher, generation leases, and theme/family projection handling.
- `demo-renderer.ts` & `runtimes/{wc,react,vue,vue2}-runtime.ts`: Adapter-specific demo mounting, outward `onXxx` event binding, and portal theme propagation (`runtime-preview-surface.ts` themes every popup and mask; a demo writes nothing for it).
- `prototype-modules.ts` & `prototype-loaders/{base,shadcn,brutalist,duostrap,liquid-glass}.ts`: Lazy module loaders for demo and prototype definitions.

## Usage in MDX

```mdx
import { PrototypePreviewer } from '@/components/PrototypePreviewer';

<PrototypePreviewer
  prototypeId="demo-shadcn-button"
  initialRuntime="wc"
  runtimes={['wc', 'react', 'vue', 'vue2']}
/>
```

Multi-prototype compositions are authored as `*.demo.ts` modules with JSON-like `DemoNode.props`; interactive callbacks are attached in `demo.setup` via `api.setProps(ref, patch)`.
