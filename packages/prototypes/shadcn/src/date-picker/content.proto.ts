import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { CALENDAR_ROOT_PROFILE } from '../calendar/root-profile';
import { setupPopupPanelMotion, setupPopupPanelRing } from '../popover/popup-paint';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';

const POPUP_PROFILE = {
  vega: 'rounded-md ring-1 ring-foreground/10 shadow-md text-sm',
  nova: 'rounded-lg ring-1 ring-foreground/10 shadow-md text-sm',
  maia: 'rounded-[var(--pui-radius-2xl)] ring-1 ring-foreground/5 shadow-2xl text-sm',
  lyra: 'rounded-none ring-1 ring-foreground/10 shadow-md text-xs',
  mira: 'rounded-lg ring-1 ring-foreground/10 shadow-md text-xs',
  luma: 'rounded-[var(--pui-radius-3xl)] ring-1 shadow-lg text-sm',
  sera: 'rounded-none ring-1 ring-foreground/10 shadow-md text-sm',
  rhea: 'rounded-[var(--pui-radius-3xl)] ring-1 shadow-lg text-sm',
  'new-york-v4': 'rounded-md border border-border shadow-md text-sm',
} as const satisfies Record<ShadcnStyleId, string>;

const datePickerContent = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-date-picker-content',
  setup(def) {
    const popup = asPopoverContent();
    const style = setupShadcnStyleSelection04(def, 'nova');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const always = def.derive<boolean>('panel', () => true);
    setupPopupPanelMotion(def, popup, always);
    def.rule({
      when: () => true,
      style: tw(
        'z-50 grid w-auto min-w-0 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-hidden gap-2 bg-popover text-popover-foreground outline-none'
      ),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(POPUP_PROFILE[profile], CALENDAR_ROOT_PROFILE[profile]),
      });
    }
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4' && read.get(reducedMotion) !== 'reduce',
      style: tw('duration-100'),
    });
    setupPopupPanelRing(def, style, always);
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none transition-none'),
    });
    return (r) => r.slot();
  },
});

export default datePickerContent;
