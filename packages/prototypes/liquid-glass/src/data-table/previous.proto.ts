import { definePrototype } from '@proto.ui/core/authoring';
import { asDataTablePrevious } from '@proto.ui/prototypes-base/data-table/previous/proto';
import { setupLiquidGlassDataTablePageControl04 } from './page-control-04';

const dataTablePrevious = definePrototype({
  name: 'liquid-glass-data-table-previous',
  setup(def) {
    const behavior = asDataTablePrevious();
    setupLiquidGlassDataTablePageControl04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { dataTablePrevious, dataTablePrevious as liquidGlassDataTablePrevious };
export default dataTablePrevious;
