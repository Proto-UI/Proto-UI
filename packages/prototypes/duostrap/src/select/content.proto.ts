import {
  defineAsHook,
  definePrototype,
  tw,
  type Definition,
  type Renderer,
} from '@proto.ui/core/authoring';
import {
  asSelectContent,
  setupSelectContent,
} from '@proto.ui/prototypes-base/select/content/proto';

const asRetainedSelectContent = defineAsHook({
  name: 'as-duostrap-retained-select-content',
  setup(def) {
    return setupSelectContent(def, {
      position: 'popper',
      overAnchor: false,
      enterDuration: 0,
      leaveDuration: 0,
      content: 'retain',
    });
  },
});

function setupContentTemplate(def: Definition, asContent: typeof asSelectContent) {
  asContent();
  // Base already defaults to zero-duration presence and owns portal, focus, and dismissal.

  // The custom Select uses the pinned .dropdown-menu box. Viewport is the
  // sole bounded scrollport; Content owns the anchored popup and its chrome.
  // A narrow available region still wins over the historical 160px minimum.
  def.rule({
    when: () => true,
    style: tw(
      'z-[1000] flex min-w-0 flex-col w-[max(var(--proto-ui-anchor-width),160px)] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] outline-none rounded-[6px] border border-[rgb(0_0_0/20%)] bg-white bg-clip-padding text-[#333] py-[5px] shadow-[0_5px_10px_rgb(0_0_0/20%)]'
    ),
  });
  return (r: Renderer) => r.el('div', {}, [r.slot()]);
}

export default definePrototype({
  name: 'duostrap-select-content',
  setup: (def) => setupContentTemplate(def, asSelectContent),
});

export const webRetainedSelectContent = definePrototype({
  name: 'duostrap-select-content-web-retained',
  setup: (def) => setupContentTemplate(def, asRetainedSelectContent),
});
