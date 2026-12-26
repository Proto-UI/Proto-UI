import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogClose } from './authoring';

export { asDialogClose };

const dialogClose = definePrototype({
  name: 'base-dialog-close',
  setup() {
    asDialogClose();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogClose;
