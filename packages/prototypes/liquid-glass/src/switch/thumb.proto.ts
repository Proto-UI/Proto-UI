import { definePrototype, delay, tw } from '@proto.ui/core/authoring';
import { asSwitchThumb } from '@proto.ui/prototypes-base/switch/thumb/proto';

// Held, the knob is glass of 58 x 38 about the same middle. The springs are fitted to the layers of
// the iOS 26.2 simulator, as those of the slider's knob are.
const HELD_SCALE = 1.58;
// Apple's knob stays glass for this long after the lift, so that a quick tap shows it too.
const LINGER_MS = 100;
const PRESS = { response: 0.25, damping: 0.58 };
const RELEASE = { response: 0.5, damping: 0.69 };
const FADE = { in: { response: 0.26, damping: 0.6 }, out: { response: 0.5, damping: 0.7 } };

// Passive, context-derived knob. It owns no value, focus, event or input. Its place is the Root's
// published percentage, settled or from a live drag, through the --pui-percentage projection.
const switchThumb = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-switch-thumb',
  setup(def) {
    const { checked, direction, disabled, dragging, pressed } = asSwitchThumb();
    const props = def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'],
        default: 'auto',
        empty: 'fallback',
      },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const contrast = def.meta.preference('preference.contrast');

    // Inside the 1px edge of the track 61 are left: 1, then 22 of travel, 37 of knob and 1.
    // The curve stays within 1.3 % of Apple's slide, a spring of response 0.275 and damping 1.1.
    def.rule({
      when: () => true,
      style: tw(
        'absolute left-[calc(1px_+_(100%_-_39px)_*_var(--pui-percentage)_/_100)] top-[calc(50%_-_12px)] block box-border h-6 w-[37px] rounded-full border border-transparent bg-white text-black pointer-events-none transition-[left] duration-350 ease-[cubic-bezier(0.2,0.15,0.12,1)]'
      ),
    });
    def.rule({
      when: (read) => read.get(direction) === 'rtl',
      style: tw(
        'left-auto right-[calc(1px_+_(100%_-_39px)_*_var(--pui-percentage)_/_100)] transition-[right]'
      ),
    });
    def.rule({
      when: (read) => read.get(dragging),
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });

    // Apple's strong green is light in dark mode, so the knob on it is black there.
    def.rule({
      when: (read) => read.get(checked) && !read.get(disabled) && read.get(contrast) === 'more',
      style: tw('bg-strong-foreground'),
    });

    const held = def.state.define<boolean>('held', { initialize: () => false });
    const letGo = def.task('letGo', { policy: 'latest', lifetime: 'view' }, async (task) => {
      await task.await(delay, LINGER_MS);
      task.set(held, false);
    });
    const follow = def.action('follow', (run) => {
      if (run.get(pressed) && !run.get(disabled)) {
        run.cancel(letGo);
        run.set(held, true);
      } else if (run.get(held)) run.start(letGo);
    });
    def.observe(pressed, follow);
    def.observe(disabled, follow);
    // As a held Button, the knob keeps its size where motion is not wanted. The glass shows the hold.
    def.view.motion({
      scale: def.derive('scale', (read) =>
        read.get(held) && read.get(reducedMotion) === 'no-preference' ? HELD_SCALE : 1
      ),
      response: def.derive('response', (read) =>
        read.get(held) ? PRESS.response : RELEASE.response
      ),
      damping: def.derive('damping', (read) => (read.get(held) ? PRESS.damping : RELEASE.damping)),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    // At rest the knob is white, as Apple's is. Only a hand on it turns it to glass.
    // Apple's glass shows everything smaller here, so the page appears above and below the track.
    def.rule({
      when: (read) =>
        read.get(held) &&
        read.get(props.material) === 'auto' &&
        read.get(reducedMotion) === 'no-preference',
      material: {
        intent: 'liquid-glass',
        variant: 'lens',
        fade: FADE,
        minify: { x: 0.88, y: 0.77, rest: 1 / HELD_SCALE },
      },
    });
    def.rule({
      when: (read) =>
        read.get(held) &&
        read.get(props.material) === 'auto' &&
        read.get(reducedMotion) !== 'no-preference',
      material: { intent: 'liquid-glass', variant: 'lens', fade: FADE },
    });

    return (r) => r.slot();
  },
});

export default switchThumb;
