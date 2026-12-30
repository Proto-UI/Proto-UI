import { consumeProvider } from '@proto.ui/core/internal';
import type {
  ContextKey,
  Definition,
  HitParticipationMode,
  StateHandle,
} from '@proto.ui/core/authoring';
import type { TransitionHandles } from '../transition/types';
import { setupMaskPresence } from './mask-presence';

export type MaskBehavior = { open: StateHandle<boolean>; asTransition: TransitionHandles };

export function setupMask<T>(
  def: Definition,
  kind: 'dialog-mask' | 'drawer-mask',
  key: ContextKey<T>,
  isOpen: (owner: T) => boolean
): MaskBehavior {
  const context = consumeProvider(def.context, key, false);
  // P-BASE-DIALOG-MASK-PASSTHROUGH
  const props = def.props.define({
    passthrough: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const mode = def.derive<HitParticipationMode>('maskHitMode', (read) =>
    read.get(props.passthrough) ? 'passthrough' : 'participating'
  );
  def.view.hitParticipation({ role: 'mask', mode, debugLabel: kind, meta: { overlayKind: kind } });

  // P-BASE-DIALOG-MASK-MODAL, P-BASE-DIALOG-MASK-NO-DISMISS, P-BASE-DIALOG-MASK-PRESENCE
  const presence = setupMaskPresence(kind);
  const open = def.state.define<boolean>('open', { initialize: () => false });
  const sync = def.action('syncMask', (run) => {
    // 直接组合 Mask 的宿主也可以在当前实例提供 Context。
    const owner = run.context.tryRead(key);
    const next = owner !== null && isOpen(owner);
    run.set(open, next);
    presence.sync(next);
  });
  def.observe(context, sync);
  def.lifecycle.onCreated(sync);

  // 离场时仍保护 Content 刚恢复的焦点，关闭请求始终由 Content 发起。
  const passthrough = def.state.define<boolean>('maskPassthrough', {
    initialize: (read) => read.get(props.passthrough),
  });
  def.observe(
    props.passthrough,
    def.action('syncPassthrough', (run) => run.set(passthrough, run.get(props.passthrough)))
  );
  def.event.on(
    'pointer.down',
    def.action('preserveFocus', () => {}),
    {
      preventDefault: (read) => !read.get(passthrough) && presence.transition.isPresent.get(),
    }
  );
  return { open, asTransition: presence.transition };
}
