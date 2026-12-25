import { asAccessible, tw, type ContextKey, type Definition } from '@proto.ui/core/authoring';
import type { StateHandle } from '@proto.ui/core/authoring';
import type { TransitionHandles } from '../transition/types';

type KeepMounted = {
  get(): unknown;
  watch(callback: (run: unknown, event: { type: string }) => void): () => void;
};
type Captured = {
  getMethod?(name: string): unknown;
  getState?(name: string): unknown;
};
export type DisclosureContent = {
  readonly open: StateHandle<boolean>;
  readonly hidden: StateHandle<boolean>;
  bindPresence(transition: TransitionHandles): void;
};
type Installed = DisclosureContent & { connect(captured: Captured): void };

/**
 * A panel whose owner says in `context` whether it is open. Without a transition it goes at once.
 * With one (C-DISCLOSURE-PRESENCE-0001) it stays until the transition ends.
 */
export function setupDisclosureContent<T extends { open: boolean }>(
  def: Definition,
  context: ContextKey<T>
): Installed {
  const props = def.props.define({
    keepMounted: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const open = def.state.define<boolean>('open', { initialize: () => false });
  const hidden = def.state.define<boolean>('hidden', { initialize: () => true });
  const keepMounted = def.state.define<boolean>('keepMounted', {
    initialize: (read) => read.get(props.keepMounted),
  });
  const bound = def.state.define<boolean>('presenceBound', { initialize: () => false });
  const present = def.state.define<boolean>('presencePresent', { initialize: () => false });
  const owner = def.context.consumeOptional(context);

  const syncPresence = def.action<[boolean], void>('syncPresence', (run, next) => {
    run.set(bound, true);
    run.set(present, next);
    run.set(hidden, !next);
  });
  def.expose.action('__disclosurePresenceSync', syncPresence);
  const sync = def.action('syncDisclosure', (run) => {
    const next = run.get(owner);
    run.set(open, next.kind === 'some' && next.value.open);
    run.set(keepMounted, run.get(props.keepMounted));
    run.set(hidden, run.get(bound) ? !run.get(present) : !run.get(open));
  });
  def.observe([owner, props.keepMounted], sync);
  def.lifecycle.onCreated(sync);

  asAccessible().state('hidden', hidden);
  def.view.presence({
    present: def.derive(
      'present',
      (read) => read.get(props.keepMounted) || read.get(open) || !read.get(hidden)
    ),
    mode: 'immediate',
  });
  def.rule({ when: (read) => read.get(hidden), style: tw('hidden') });
  def.expose.state('open', open);
  def.expose.state('hidden', hidden);

  // A transition is still a 0.3 part, so its handles meet the 0.4 states here.
  const links = new Map<string, unknown>();
  const bindPresence = (next: TransitionHandles) => {
    if (typeof next.bindOpenContext !== 'function' || typeof next.isPresent !== 'object')
      throw new Error('[Disclosure] presence binding requires a Transition handle.');
    if (links.has('transition')) {
      if (Object.is(links.get('transition'), next)) return;
      throw new Error('[Disclosure] presence is already bound.');
    }
    links.set('transition', next);
    next.bindOpenContext({ context, field: 'open' } as never);
    const kept = links.get('keepMounted') as KeepMounted | undefined;
    kept?.watch((_run, event) => {
      if (event.type === 'next') next.retainClosedView(Boolean(kept.get()));
    });
    next.isPresent.watch((_run, event) => {
      if (event.type !== 'next') return;
      try {
        (links.get('sync') as ((present: boolean) => unknown) | undefined)?.(next.isPresent.get());
      } catch {
        // The host is gone. A late end of the transition has nobody to tell.
      }
    });
  };
  const connect = (captured: Captured) => {
    links.set('sync', captured.getMethod?.('__disclosurePresenceSync'));
    links.set('keepMounted', captured.getState?.('keepMounted'));
  };
  return { open, hidden, bindPresence, connect };
}

export function projectDisclosureContent(captured: Captured, installed: unknown) {
  const { connect, ...content } = installed as Installed;
  connect(captured);
  return content;
}
