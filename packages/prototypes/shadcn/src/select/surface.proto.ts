import { definePrototype } from '@proto.ui/core/authoring';
import { asSelectSurface } from '@proto.ui/prototypes-base/select/surface/proto';
import { setupSelectPaint } from './visual';

const selectSurface = definePrototype({
  name: 'shadcn-select-surface',
  setup(def) {
    asSelectSurface();
    const backdrop = setupSelectPaint(def);
    return (r) => r.el('div', {}, [r.decoration(backdrop), r.slot()]);
  },
});
export default selectSurface;
