import {
  tw,
  type ContextKey,
  type Definition,
  type PresenceOwnerHandle,
  type PresenceSample,
  type StateHandle,
  type PresenceViewHandle,
  type ReadContext,
  type ReadHandle,
} from '@proto.ui/core/authoring';
import type {
  TransitionConfig,
  TransitionInitialOpenBinding,
  TransitionInitialOpenSource,
  TransitionState,
} from '../transition/types';

// 两种捕获方式共用控制接口，旧调用方另外取得借用状态。
export type MenuPresence = {
  presentHandle: StateHandle<boolean>;
  controls: PresenceViewHandle['controls'];
  configure(config: TransitionConfig): void;
  presentationOwner: PresenceOwnerHandle['ref'];
  bindInitialOpen: TransitionInitialOpenBinding;
  bindOpenContext: TransitionInitialOpenBinding;
  retainClosedView(keep: boolean): void;
};

export function menuPresence(
  def: Definition,
  open: ReadHandle<boolean>
): MenuPresence & {
  transitionState: StateHandle<TransitionState>;
  isPresent: StateHandle<boolean>;
} {
  const props = def.props.define({
    open: { type: 'boolean', optional: true, empty: 'fallback' },
    defaultOpen: { type: 'boolean', optional: true, empty: 'fallback' },
    appear: { type: 'boolean', optional: true, empty: 'fallback' },
    enterDuration: { type: 'number', optional: true, empty: 'fallback' },
    leaveDuration: { type: 'number', optional: true, empty: 'fallback' },
    interrupt: {
      type: 'enum',
      options: ['reverse', 'wait', 'immediate'],
      optional: true,
      empty: 'fallback',
    },
  });
  let defaults: TransitionConfig = {};
  let installed = false;
  const ensureSetup = () => {
    if (installed) throw new Error('[asTransition] configuration requires setup');
  };
  def.lifecycle.onCreated(
    def.action('sealTransition', () => {
      installed = true;
    })
  );

  // 初始来源只采样一次。持续绑定则由同一实例的上下文订阅驱动。
  function binding() {
    let source: { context: object; field: string } | undefined;
    let readField: ((read: ReadContext) => boolean) | undefined;
    const bind: TransitionInitialOpenBinding = (next) => {
      ensureSetup();
      if (source !== undefined) {
        if (source.context === next.context && source.field === next.field) return;
        throw new Error('[asTransition] open source is already bound');
      }
      source = next;
      const context = def.context.consume(next.context as ContextKey<Record<string, unknown>>);
      readField = (read) => {
        const value = read.get(context)[next.field];
        if (typeof value !== 'boolean') throw new Error('[asTransition] expected a boolean field');
        return value;
      };
    };
    return { bind, read: (read: ReadContext) => readField?.(read) };
  }
  const initialSource = binding();
  const openSource = binding();
  const ownInitial = (read: ReadContext) => {
    const input = read.get(props.open);
    const fallback = read.get(props.defaultOpen);
    if (input.kind === 'present') return input.value;
    if (fallback.kind === 'present') return fallback.value;
    return initialSource.read(read) ?? false;
  };
  const seed = def.state.define<boolean>('initialPresence', { initialize: ownInitial });
  def.observe(
    open,
    def.action('retireInitialPresence', (run) => run.set(seed, false))
  );
  const target = def.derive(
    'transitionTarget',
    (read) => openSource.read(read) ?? (read.get(open) || read.get(seed))
  );
  const transitionState = def.state.define<TransitionState>('transitionState', {
    initialize: () => 'closed',
  });
  const isPresent = def.state.define<boolean>('isPresent', { initialize: () => false });
  const initial = def.state.define<boolean>('openFromStart', {
    initialize: (read) => {
      const appear = read.get(props.appear);
      const animate = appear.kind === 'present' ? appear.value : defaults.appear === true;
      return (
        read.get(target) && !animate && (read.get(seed) || (defaults.enterDuration ?? 0) === 0)
      );
    },
  });
  const beforeEnter = def.expose.event<void>('beforeEnter');
  const afterEnter = def.expose.event<void>('afterEnter');
  const beforeLeave = def.expose.event<void>('beforeLeave');
  const afterLeave = def.expose.event<void>('afterLeave');
  function milliseconds(read: ReadContext, entering: boolean) {
    const input = read.get(entering ? props.enterDuration : props.leaveDuration);
    const fallback = entering ? defaults.enterDuration : defaults.leaveDuration;
    const ms =
      input.kind === 'present'
        ? input.value
        : typeof fallback === 'number'
          ? fallback
          : (fallback?.get() ?? 0);
    return ms > 0 ? ms : 0;
  }
  const duration = def.derive('phaseDuration', (read) => {
    if (read.get(initial)) return -1;
    const policy = defaults.completion;
    if (policy !== undefined && policy !== 'timer') return policy.timeoutMs;
    return milliseconds(read, read.get(target));
  });
  const interrupt = def.derive('interruptMode', (read) => {
    const input = read.get(props.interrupt);
    return input.kind === 'present' ? input.value : (defaults.interrupt ?? 'reverse');
  });
  let retained: boolean | undefined;
  let shown = false;
  let revision = 0;
  let awaiting = false;
  const view: PresenceViewHandle = def.view.presence({
    present: target,
    mode: 'transition',
    duration,
    interrupt,
    onSample: def.action('phaseChanged', (run, sample: PresenceSample) => {
      const phase = sample.phase;
      const next =
        phase === 'mounting'
          ? 'entering'
          : phase === 'present'
            ? 'entered'
            : phase === 'unmounting'
              ? 'leaving'
              : phase === 'preparing'
                ? 'preparing'
                : 'closed';
      const previous = run.get(transitionState);
      if (previous === next) return;
      const silent =
        run.get(initial) || next === 'preparing' || (previous === 'preparing' && next === 'closed');
      if (next !== 'entering' && next !== 'preparing') run.set(initial, false);
      shown = next !== 'closed';
      run.set(isPresent, shown);
      run.set(transitionState, next);
      if (retained !== undefined) view.setPresent(retained || shown);
      const policy = defaults.completion;
      if (policy !== undefined && policy !== 'timer') {
        if (awaiting && (next === 'closed' || next === 'entered')) {
          awaiting = false;
          owner.settle('deadline');
        }
        awaiting = next === 'entering' || next === 'leaving';
        const durationMs = awaiting ? milliseconds(run, next === 'entering') : 0;
        revision += 1;
        owner.publish({
          revision,
          phase: next,
          attempt: awaiting ? { ownerEpoch: 1, phaseAttempt: revision } : null,
          completion: 'presentation',
          durationMs,
          timeoutMs: policy.timeoutMs,
        });
        if (awaiting && (durationMs === 0 || durationMs >= policy.timeoutMs)) {
          owner.settle(durationMs === 0 ? 'zero-duration' : 'invalid-policy');
        }
      }
      if (!silent)
        run.emit(
          next === 'entering'
            ? beforeEnter
            : next === 'entered'
              ? afterEnter
              : next === 'leaving'
                ? beforeLeave
                : afterLeave,
          undefined
        );
    }),
  });
  const owner = view.owner();
  owner.onCompletionRequest(({ receipt }) => {
    if (awaiting && owner.isCurrent(receipt)) {
      awaiting = false;
      view.controls.complete();
    }
  });
  const configure = (config: TransitionConfig) => {
    ensureSetup();
    const next = { ...defaults, ...config };
    const policy = next.completion ?? 'timer';
    const enter = next.enterDuration ?? 0;
    const leave =
      typeof next.leaveDuration === 'number'
        ? next.leaveDuration
        : (next.leaveDuration?.get() ?? 0);
    if (!(enter >= 0 && enter < Infinity && leave >= 0 && leave < Infinity))
      throw new Error('[asTransition] durations must be finite non-negative numbers.');
    if (policy !== 'timer') {
      if (!(policy.timeoutMs > 0 && policy.timeoutMs < Infinity))
        throw new Error('[asTransition] invalid completion timeout');
      if (enter >= policy.timeoutMs || leave >= policy.timeoutMs)
        throw new Error('[asTransition] presentation duration must be shorter than timeoutMs.');
    }
    defaults = next;
    if (config.coldEntryPreparation !== undefined)
      view.configure({ coldEntryPreparation: config.coldEntryPreparation });
  };
  const retainClosedView = (keep: boolean) => {
    retained = keep;
    view.setPresent(keep || shown);
  };
  const controls = view.controls;
  def.expose.state('transitionState', transitionState);
  def.expose.state('isPresent', isPresent);
  def.expose.action('enter', def.action('enter', controls.enter));
  def.expose.action('leave', def.action('leave', controls.leave));
  def.expose.action('complete', def.action('complete', controls.complete));
  def.expose.query('getPresentationOwner', () => owner.ref);
  def.expose.action(
    'configurePresentation',
    def.action('configurePresentation', (_run, config: TransitionConfig) => configure(config))
  );
  def.expose.action(
    'bindInitialOpen',
    def.action(
      'bindInitialOpen',
      (_run, source: TransitionInitialOpenSource<Record<string, boolean>>) =>
        initialSource.bind(source)
    )
  );
  def.expose.action(
    'bindOpenContext',
    def.action(
      'bindOpenContext',
      (_run, source: TransitionInitialOpenSource<Record<string, boolean>>) =>
        openSource.bind(source)
    )
  );
  def.expose.action(
    'retainClosedView',
    def.action('retainClosedView', (_run, keep: boolean) => retainClosedView(keep))
  );
  def.expose.query('capturePreparation', controls.capturePreparation);
  def.expose.value('controls', controls);
  def.lifecycle.onUnmounted(
    def.action('clearPresence', (run) => {
      awaiting = false;
      shown = false;
      run.set(initial, false);
      run.set(transitionState, 'closed');
      run.set(isPresent, false);
    })
  );
  def.rule({ when: (read) => !read.get(target) && !read.get(isPresent), style: tw('hidden') });
  return {
    transitionState,
    isPresent,
    presentHandle: isPresent,
    controls,
    configure,
    presentationOwner: owner.ref,
    bindInitialOpen: initialSource.bind,
    bindOpenContext: openSource.bind,
    retainClosedView,
  };
}
