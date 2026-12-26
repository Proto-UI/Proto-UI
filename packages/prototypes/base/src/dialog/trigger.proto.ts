import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogTrigger } from './authoring';

export { asDialogTrigger };

const dialogTrigger = definePrototype({
  name: 'base-dialog-trigger',
  setup() {
    asDialogTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogTrigger;
