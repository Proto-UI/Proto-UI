import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogClose } from '@proto.ui/prototypes-base/dialog/authoring';
import { HELD_GROWTH, PRESS, RELEASE } from '../held-button';
import { asHeldDialogPart } from '../held-panel.proto';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS } from '../interactive-surface';
import {
  EDGE,
  FILL_DESTRUCTIVE,
  FILL_DESTRUCTIVE_STRONG,
  FILL_DISABLED,
  FILL_PROMINENT_STRONG,
  PANEL_COMMAND,
  PANEL_COMMAND_FINE,
} from '../overlay-surface';

export type LiquidGlassDialogCloseProps = {
  disabled?: boolean;
  prominence?: 'regular' | 'prominent' | 'destructive';
};

const dialogClose = definePrototype({
  name: 'liquid-glass-dialog-close',
  setup(def) {
    const { pressed, disabled, focusVisible } = asDialogClose();
    asHeldDialogPart();
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent', 'destructive'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const forced = def.meta.preference('preference.forcedColors');
    const reduced = def.meta.preference('preference.reducedMotion');
    const held = def.derive('held', (read) => read.get(pressed) && !read.get(disabled));
    const outlined = def.derive(
      'outlined',
      (read) => read.get(contrast) === 'more' || read.get(forced) === 'active'
    );
    const lit = def.derive('lit', (read) => !read.get(disabled) && !read.get(outlined));

    // 白色面板上的透明玻璃没有提亮空间。中性着色给光斑留出可见的亮度差。
    def.rule({ when: () => true, style: tw(PANEL_COMMAND) });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(PANEL_COMMAND_FINE) });
    def.rule({
      when: (read) => read.get(props.prominence) === 'regular',
      style: tw('bg-border text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.prominence) === 'regular' && read.get(contrast) === 'more',
      style: tw('bg-border text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.prominence) === 'prominent',
      style: tw('bg-primary text-black'),
    });
    def.rule({
      when: (read) => read.get(props.prominence) === 'prominent' && read.get(contrast) === 'more',
      style: tw(FILL_PROMINENT_STRONG),
    });
    def.rule({
      when: (read) => read.get(props.prominence) === 'destructive',
      style: tw(FILL_DESTRUCTIVE),
    });
    def.rule({
      when: (read) => read.get(props.prominence) === 'destructive' && read.get(contrast) === 'more',
      style: tw(FILL_DESTRUCTIVE_STRONG),
    });
    def.rule({ when: (read) => read.get(outlined), style: tw(EDGE) });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });
    def.view.motion({
      grow: def.derive('grow', (read) =>
        read.get(held) && read.get(reduced) === 'no-preference' ? HELD_GROWTH : 0
      ),
      response: def.derive('response', (read) =>
        read.get(held) ? PRESS.response : RELEASE.response
      ),
      damping: def.derive('damping', (read) => (read.get(held) ? PRESS.damping : RELEASE.damping)),
      pull: def.derive('pull', (read) => (read.get(held) ? 1 : 0)),
      light: def.derive('light', (read) => (read.get(lit) && read.get(held) ? 0.7 : 0)),
      hoverLight: def.derive('hoverLight', (read) => (read.get(lit) ? 0.4 : 0)),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogClose;
