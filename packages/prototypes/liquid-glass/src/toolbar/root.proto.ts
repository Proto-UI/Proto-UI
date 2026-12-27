import { definePrototype, tw } from '@proto.ui/core/authoring';
import { BAR_PRESS, BAR_RELEASE, asHeldBar } from '../held-bar.proto';
import { asToolbarRoot, type ToolbarRootProps } from '@proto.ui/prototypes-base/toolbar';

export interface LiquidGlassToolbarRootProps extends ToolbarRootProps {
  material?: 'auto' | 'opaque';
}

// Apple's bar group in the iOS 26.2 simulator: 153.7 px wide, 169.4 while held.
const HELD_GROWTH = 15.7;
const MATERIAL_OPTIONS = ['auto', 'opaque'] as const;

const toolbarRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-toolbar-root',
  setup(def) {
    const props = def.props.define({
      material: { type: 'enum', options: MATERIAL_OPTIONS, default: 'auto', empty: 'fallback' },
    });

    const { disabled, orientation } = asToolbarRoot();
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');

    // Floating glass pill with 4px inset around 36px touch / 28px pointer controls.
    // Glass draws its own edge; only high-contrast or forced-colors modes add a border.
    def.rule({
      when: () => true,
      style: tw(
        'bg-secondary text-secondary-foreground shadow-md p-1 flex w-fit max-w-full min-w-0 gap-1'
      ),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw('border border-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row items-center rounded-full'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-col items-stretch rounded-[22px]'),
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'opaque' ||
        read.get(reducedTransparency) !== 'no-preference' ||
        read.get(forcedColors) !== 'none',
      style: tw('shadow-sm'),
    });
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) => read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass' },
    });
    const { held } = asHeldBar();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const answers = def.derive('answers', (read) => read.get(held) && !read.get(disabled));
    // The group answers as one body, whichever command is under the finger.
    def.view.motion({
      grow: def.derive('grow', (read) =>
        read.get(answers) && read.get(reducedMotion) === 'no-preference' ? HELD_GROWTH : 0
      ),
      response: def.derive('response', (read) =>
        read.get(answers) ? BAR_PRESS.response : BAR_RELEASE.response
      ),
      damping: def.derive('damping', (read) =>
        read.get(answers) ? BAR_PRESS.damping : BAR_RELEASE.damping
      ),
      pull: def.derive('pull', (read) => (read.get(answers) ? 1 : 0)),
      light: def.derive('light', (read) =>
        read.get(answers) && read.get(contrast) !== 'more' && read.get(forcedColors) !== 'active'
          ? 1
          : 0
      ),
    });
    return (r) => r.slot();
  },
});

export default toolbarRoot;
