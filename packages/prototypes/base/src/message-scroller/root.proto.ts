import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { MESSAGE_SCROLLER_CONTEXT, MESSAGE_SCROLLER_FAMILY } from './authoring';
import { projectChildren } from '../resizable/part';
import type { MessageScrollerRootHookResult } from './types';

/** A count of whole messages, 0 when the application gives none. */
function wholeCount(given: number): number {
  return given >= 1 && given - given === 0 ? given - (given % 1) : 0;
}

export const asMessageScrollerRoot: AsHook<MessageScrollerRootHookResult> =
  defineAsHook<MessageScrollerRootHookResult>({
    name: 'as-message-scroller-root',
    setup(def) {
      def.anatomy.claim(MESSAGE_SCROLLER_FAMILY, { role: 'root' });
      const props = def.props.define({
        newContentCount: { type: 'number', default: 0, empty: 'fallback' },
        a11yLabel: { type: 'string', default: 'Messages', empty: 'fallback' },
      });
      const atEnd = def.state.define<boolean>('atEnd', { initialize: () => true });
      const following = def.state.define<boolean>('following', { initialize: () => true });
      def.expose.action(
        '__see',
        def.action<[boolean, boolean], void>('see', (run, end, follows) => {
          run.set(atEnd, end);
          run.set(following, follows);
        })
      );
      def.context.provide(MESSAGE_SCROLLER_CONTEXT, (read) => ({
        atEnd: read.get(atEnd),
        following: read.get(following),
        newContentCount: wholeCount(read.get(props.newContentCount)),
        a11yLabel: read.get(props.a11yLabel),
      }));
      return { atEnd, following };
    },
    projectHandle: (captured) => projectChildren(captured),
  });

const messageScrollerRoot = definePrototype({
  name: 'base-message-scroller-root',
  setup() {
    asMessageScrollerRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default messageScrollerRoot;
