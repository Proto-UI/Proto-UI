import { definePrototype } from '@proto.ui/core/authoring';
import { setupShadcnStyleScope04 } from './authoring';
import { SHADCN_STYLE_SCOPE } from './context';

/** Shared style carrier: provides the 0.4 scope and keeps the legacy style field view. */
const styleScope = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'shadcn-style-scope',
  setup(def) {
    const resolved = setupShadcnStyleScope04(def);
    // Legacy ContextKey shares the 0.4 runtime key shape; cast bridges TS types only.
    // 0.4 context snapshots reject null, so omit `style` (legacy readers fall back via `?.style`).
    def.context.provide(SHADCN_STYLE_SCOPE as never, (read) => {
      const value = read.get(resolved);
      if (value === 'inherit') return {};
      return { style: value };
    });
    return (r) => r.slot();
  },
});
export default styleScope;
