import type {
  ActionContext,
  ActionHandle,
  Definition,
  PropHandle,
  StateHandle,
} from '@proto.ui/core/authoring';
import { asRootLabel } from './root-label.proto';

export type OverlayFocusReason = 'programmatic' | 'keyboard' | 'pointer';

export type OverlayRoot = {
  open: StateHandle<boolean>;
  /** Counts the times that it opened. */
  openSessionId: StateHandle<number>;
  disabled: PropHandle<boolean>;
  a11yLabel: PropHandle<string>;
  /** What caused the last request, and what moved the focus with it. */
  requestReason: StateHandle<string>;
  focusReason: StateHandle<OverlayFocusReason>;
  openByMethod: ActionHandle<[reason?: string], void>;
  /** Requests `open` for a part of the root's own family. */
  ask(run: ActionContext, open: boolean, reason: string, source: OverlayFocusReason): void;
};

/**
 * The root of an overlay that opens and closes on request. A given `open` stays with its owner,
 * who hears of each request through `openChange`.
 */
export function setupOverlayRoot(def: Definition): OverlayRoot {
  const { disabled, a11yLabel } = asRootLabel();
  const props = def.props.define({
    open: { type: 'boolean', optional: true, empty: 'fallback' },
    defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const open = def.state.define<boolean>('open', {
    initialize: (read) => {
      const owned = read.get(props.open);
      return owned.kind === 'present' ? owned.value : read.get(props.defaultOpen);
    },
  });
  const openSessionId = def.state.define<number>('openSessionId', {
    initialize: (read) => (read.get(open) ? 1 : 0),
  });
  const requestedOpen = def.state.define<boolean>('requestedOpen', { initialize: () => false });
  const requestReason = def.state.define<string>('requestReason', { initialize: () => '' });
  const focusReason = def.state.define<OverlayFocusReason>('focusReason', {
    initialize: () => 'programmatic',
  });
  const openChange = def.expose.event<{
    open: boolean;
    reason: string;
    focusReason: OverlayFocusReason;
  }>('openChange');

  const accept = (run: ActionContext, next: boolean) => {
    if (run.get(open) === next) return;
    if (next) run.set(openSessionId, run.get(openSessionId) + 1);
    run.set(open, next);
  };
  const ask = (run: ActionContext, next: boolean, reason: string, source: OverlayFocusReason) => {
    run.set(requestedOpen, next);
    run.set(requestReason, reason);
    run.set(focusReason, source);
    if (run.get(props.open).kind === 'omitted') accept(run, next);
    run.emit(openChange, { open: next, reason, focusReason: source });
  };
  const syncOwner = def.action('syncOwner', (run) => {
    const owned = run.get(props.open);
    if (owned.kind === 'omitted') return;
    // An owner that opens or closes without a request moves the focus itself.
    if (owned.value !== run.get(open) && owned.value !== run.get(requestedOpen)) {
      run.set(requestedOpen, owned.value);
      run.set(requestReason, '');
      run.set(focusReason, 'programmatic');
    }
    accept(run, owned.value);
  });
  def.observe(props.open, syncOwner);

  const request = def.action<[boolean, string, string], void>(
    'request',
    (run, next, reason, source) =>
      ask(
        run,
        next,
        reason,
        source === 'keyboard' || source === 'pointer' ? source : 'programmatic'
      )
  );
  const byMethod = (run: ActionContext, next: boolean, reason: string) => {
    if (!run.get(disabled)) ask(run, next, reason, 'programmatic');
  };
  def.expose.state('open', open);
  def.expose.method('request', request);
  def.expose.method(
    'close',
    def.action<[reason?: string], void>('close', (run, reason = 'programmatic') =>
      byMethod(run, false, reason)
    )
  );
  def.expose.method(
    'toggle',
    def.action<[reason?: string], void>('toggle', (run, reason = 'programmatic') =>
      byMethod(run, !run.get(open), reason)
    )
  );
  const openByMethod = def.action<[reason?: string], void>(
    'openByMethod',
    (run, reason = 'programmatic') => byMethod(run, true, reason)
  );
  return { disabled, a11yLabel, open, openSessionId, requestReason, focusReason, openByMethod, ask };
}
