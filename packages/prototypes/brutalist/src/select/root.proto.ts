import type { Prototype } from '@proto.ui/core';
import { definePrototype } from '@proto.ui/core/authoring';
import { asSelectRoot } from '@proto.ui/prototypes-base/select/root/proto';
import type { BrutalistSelectRootExposes, BrutalistSelectRootProps } from './types';

const selectRoot = definePrototype({
  name: 'brutalist-select-root',
  setup() {
    // Base is the only owner of open, value, disabled and collection state.
    asSelectRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<BrutalistSelectRootProps, BrutalistSelectRootExposes>;

export default selectRoot;
