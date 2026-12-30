// PROBE ONLY (branch cyjin-yl/swarm-lg-data-04-probe, never proposed for merge).
// Natural 0.4 authoring migration of the Liquid Glass Transition over the
// still-0.3 Base `asTransition` hook: reads the borrowed phase handle through
// the 0.4 `read.get` API.
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTransition } from '@proto.ui/prototypes-base/transition';

export const transition = definePrototype({
  name: 'liquid-glass-transition',
  setup(def) {
    const behavior = asTransition();
    const phase = behavior.transitionState;
    def.rule({
      when: (read) => {
        const value = read.get(phase);
        return value === 'entering' || value === 'entered';
      },
      style: tw('opacity-100'),
    });
    def.rule({
      when: (read) => {
        const value = read.get(phase);
        return value === 'closed' || value === 'preparing' || value === 'leaving';
      },
      style: tw('opacity-0'),
    });
    return (r) => r.slot();
  },
});

export default transition;
