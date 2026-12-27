// Neutral opaque Surface projection. No material/glass or extra family component parity claim.
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonDefaultSurfaceSize,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';
import { asSurfaceRoot } from '@proto.ui/prototypes-base/surface/proto';
export const DuostrapSurfaceRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-surface-root',
  setup(def) {
    const inherited = asSurfaceRoot();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const local = def.props.define({
      actionProfile: { type: 'enum', options: ['none', 'button'], default: 'none' },
      colorContext: { type: 'enum', options: ['default', 'navbar'], default: 'default' },
    });
    // Fade stays independent of actionProfile so any passive surface can follow Transition.
    def.rule({
      when: (read) => read.get(inherited.fade) === true,
      style: tw('surface-fade'),
    });
    def.rule({
      when: (read) =>
        read.get(inherited.fade) === true &&
        (read.get(inherited.transitionState) === 'closed' ||
          read.get(inherited.transitionState) === 'preparing' ||
          read.get(inherited.transitionState) === 'leaving'),
      style: tw('opacity-0'),
    });
    def.rule({
      when: (read) =>
        read.get(inherited.fade) === true &&
        (read.get(inherited.transitionState) === 'entering' ||
          read.get(inherited.transitionState) === 'entered'),
      style: tw('opacity-100'),
    });
    // Presentation context is opt-in and applies only to transparent navigation.
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.variant) === 'scrim',
      style: tw('bg-black/80'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'default',
      style: tw('rounded-[4px]'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'none',
      style: tw('rounded-none'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'sm',
      style: tw('rounded-sm'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'md',
      style: tw('rounded-md'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'lg',
      style: tw('rounded-lg'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'xl',
      style: tw('rounded-xl'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.radius) === 'full',
      style: tw('rounded-full'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.border) === 'all' &&
        !(read.get(inherited.variant) === 'solid') &&
        !(read.get(inherited.variant) === 'outline' && read.get(inherited.elevation) === 'raised'),
      style: tw('border border-border'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.border) === 'all' &&
        read.get(inherited.variant) === 'outline' &&
        read.get(inherited.elevation) === 'raised',
      style: tw('border border-[#ddd]'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.border) === 'all' &&
        read.get(inherited.variant) === 'solid',
      style: tw('border'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.border) === 'bottom',
      style: tw('border-b border-border'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.border) === 'none',
      style: tw('border-0'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'transparent' &&
        read.get(local.colorContext) === 'default',
      style: tw('bg-transparent text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'transparent' &&
        read.get(local.colorContext) === 'navbar',
      // Paired with THEME navbar-foreground in both modes; never page foreground.
      style: tw('text-white'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'transparent' &&
        read.get(local.colorContext) === 'navbar' &&
        read.get(inherited.hovered) === false &&
        read.get(inherited.pressed) === false &&
        read.get(inherited.current) === false,
      style: tw('bg-transparent shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'transparent' &&
        read.get(local.colorContext) === 'navbar' &&
        read.get(inherited.hovered) === true &&
        read.get(inherited.pressed) === false &&
        read.get(inherited.current) === false,
      style: tw('bg-black/10 shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'transparent' &&
        read.get(local.colorContext) === 'navbar' &&
        (read.get(inherited.pressed) === true || read.get(inherited.current) === true),
      style: tw('bg-black/20', duostrapButtonPressed),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'transparent' &&
        read.get(local.colorContext) === 'navbar' &&
        read.get(inherited.focusVisible) === true,
      style: tw('forced-colors-focus-outline ring-2 ring-white ring-offset-0'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.variant) === 'outline',
      style: tw('bg-background text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.variant) === 'secondary',
      style: tw('bg-secondary text-secondary-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.variant) === 'muted',
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.variant) === 'accent',
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' && read.get(inherited.variant) === 'solid',
      style: tw(
        duostrapButtonRestFill.primary,
        'text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_rgb(0_0_0/25%)_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.elevation) === 'raised' &&
        !(read.get(inherited.variant) === 'solid' || read.get(inherited.variant) === 'outline'),
      style: tw('shadow-sm'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'outline' &&
        read.get(inherited.elevation) === 'raised',
      style: tw('shadow-[0_1px_3px_rgb(0_0_0/5.5%)]'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'solid' &&
        read.get(inherited.elevation) === 'raised' &&
        read.get(inherited.pressed) === false,
      style: tw(duostrapButtonRaised),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'solid' &&
        read.get(inherited.pressed) === true,
      style: tw(duostrapButtonPressed),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.focusVisible) === true &&
        !(
          read.get(inherited.variant) === 'transparent' && read.get(local.colorContext) === 'navbar'
        ),
      style: tw(
        'forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'solid' &&
        (read.get(inherited.hovered) === true || read.get(inherited.focusVisible) === true) &&
        read.get(inherited.pressed) === false,
      style: tw(duostrapButtonInteractiveFill.primary),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'solid' &&
        read.get(inherited.pressed) === true,
      style: tw(duostrapButtonFlatFill.primary),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.pressed) === true &&
        !(read.get(inherited.variant) === 'solid') &&
        !(
          read.get(inherited.variant) === 'transparent' && read.get(local.colorContext) === 'navbar'
        ),
      style: tw('translate-y-px shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        read.get(inherited.variant) === 'secondary' &&
        read.get(inherited.hovered) === true,
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'none' &&
        (read.get(inherited.variant) === 'outline' ||
          (read.get(inherited.variant) === 'transparent' &&
            read.get(local.colorContext) === 'default')) &&
        (read.get(inherited.hovered) === true || read.get(inherited.current) === true),
      style: tw('bg-muted text-foreground'),
    });
    // A passive .btn recipe, not a second Button protocol. Keep these Rules
    // exclusive with generic Surface paint so no card/thumbnail rule competes.
    def.rule({
      when: (read) => read.get(local.actionProfile) === 'button',
      style: tw(
        duostrapButtonDefaultSurfaceSize,
        'inline-flex items-center justify-center border select-none'
      ),
    });
    const surfaceButtonVariants = [
      ['solid', 'primary'],
      ['secondary', 'default'],
      ['outline', 'default'],
      ['muted', 'default'],
      ['accent', 'default'],
      ['scrim', 'default'],
    ] as const;
    for (let i = 0; i < surfaceButtonVariants.length; i++) {
      const pair = surfaceButtonVariants[i]!;
      const surfaceVariant = pair[0];
      const buttonVariant = pair[1];
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === 'button' &&
          read.get(inherited.variant) === surfaceVariant,
        style: tw(
          buttonVariant === 'default'
            ? 'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
            : 'text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_rgb(0_0_0/25%)_rgb(0_0_0/10%)]'
        ),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === 'button' &&
          read.get(inherited.variant) === surfaceVariant &&
          read.get(inherited.pressed) === false &&
          read.get(inherited.hovered) === false &&
          read.get(inherited.focusVisible) === false,
        style: tw(duostrapButtonRestFill[buttonVariant], duostrapButtonRaised),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === 'button' &&
          read.get(inherited.variant) === surfaceVariant &&
          read.get(inherited.pressed) === false &&
          (read.get(inherited.hovered) === true || read.get(inherited.focusVisible) === true),
        style: tw(duostrapButtonInteractiveFill[buttonVariant], duostrapButtonRaised),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === 'button' &&
          read.get(inherited.variant) === surfaceVariant &&
          read.get(inherited.pressed) === true &&
          read.get(inherited.hovered) === false &&
          read.get(inherited.focusVisible) === false,
        style: tw(duostrapButtonFlatFill[buttonVariant], duostrapButtonPressed),
      });
      def.rule({
        when: (read) =>
          read.get(local.actionProfile) === 'button' &&
          read.get(inherited.variant) === surfaceVariant &&
          read.get(inherited.pressed) === true &&
          (read.get(inherited.hovered) === true || read.get(inherited.focusVisible) === true),
        style: tw(duostrapButtonPressedFill[buttonVariant], duostrapButtonPressed),
      });
    }
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'button' && read.get(inherited.variant) === 'transparent',
      style: tw('bg-transparent text-foreground border-transparent shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(local.actionProfile) === 'button' && read.get(inherited.focusVisible) === true,
      style: tw(
        'forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background'
      ),
    });
    return (renderer) => renderer.slot();
  },
});
export default DuostrapSurfaceRoot;
