import type {
  Definition,
  DerivedHandle,
  PresenceSample,
  ReadContext,
} from '@proto.ui/core/authoring';
import type { TransitionConfig, TransitionState } from '../transition/types';

/** 搜索内容既由根节点驱动，也保留包装器对过渡阶段的直接控制。 */
export function setupSearchPresence(def: Definition, open: DerivedHandle<boolean>) {
  const props = def.props.define({
    open: { type: 'boolean', optional: true, controlMode: 'dynamic', empty: 'fallback' },
    defaultOpen: { type: 'boolean', optional: true, empty: 'fallback' },
    appear: { type: 'boolean', default: false, empty: 'fallback' },
    enterDuration: { type: 'number', default: 0, empty: 'fallback' },
    leaveDuration: { type: 'number', default: 0, empty: 'fallback' },
    interrupt: {
      type: 'enum',
      options: ['reverse', 'wait', 'immediate'],
      default: 'reverse',
      empty: 'fallback',
    },
  });
  const beforeEnter = def.expose.event<void>('beforeEnter');
  const afterEnter = def.expose.event<void>('afterEnter');
  const beforeLeave = def.expose.event<void>('beforeLeave');
  const afterLeave = def.expose.event<void>('afterLeave');
  const transitionState = def.state.define<TransitionState>('transitionState', {
    initialize: () => 'closed',
  });
  const isPresent = def.derive('isPresent', (read) => read.get(transitionState) !== 'closed');
  def.expose.state('transitionState', transitionState);
  def.expose.state('isPresent', isPresent);

  type Source = { context: Parameters<typeof def.context.consume>[0]; field: string };
  const binding = () => {
    let source: Source | undefined;
    let get: ((read: ReadContext) => boolean) | undefined;
    return {
      bind(next: Source) {
        requireSetup();
        if (source !== undefined) {
          if (next.context === source.context && next.field === source.field) return;
          throw new Error('SearchContent open source is already bound');
        }
        const field = next.field;
        const owner = def.context.consume(next.context);
        source = { context: next.context, field };
        get = (read) => {
          const value = (read.get(owner) as Record<string, unknown>)[field];
          if (typeof value !== 'boolean') throw new TypeError('Expected a boolean open field');
          return value;
        };
      },
      read: (read: ReadContext) => get?.(read),
    };
  };
  let created = false;
  function requireSetup() {
    if (created) throw new Error('SearchContent transition configuration requires setup');
  }
  const initial = binding();
  const bound = binding();
  def.expose.value('bindInitialOpen', initial.bind);
  def.expose.value('bindOpenContext', bound.bind);
  const target = def.derive('presenceTarget', (read) => bound.read(read) ?? read.get(open));
  const still = def.state.define<boolean>('initiallyPresent', {
    initialize: (read) => {
      const controlled = read.get(props.open);
      const fallback = read.get(props.defaultOpen);
      const shown =
        bound.read(read) ??
        (controlled.kind === 'present'
          ? controlled.value
          : fallback.kind === 'present'
            ? fallback.value
            : (initial.read(read) ?? read.get(open)));
      return !!shown && !read.get(props.appear);
    },
  });
  def.lifecycle.onCreated(
    def.action('initialPhase', (run) => {
      created = true;
      if (run.get(still) && run.get(target)) run.set(transitionState, 'entered');
    })
  );
  const enterDuration = def.derive('enterTime', (read) => {
    const ms = read.get(props.enterDuration);
    return !read.get(still) && ms > 0 ? ms : -1;
  });
  const leaveDuration = def.derive('leaveTime', (read) => {
    const ms = read.get(props.leaveDuration);
    return ms > 0 ? ms : -1;
  });
  const sample = def.action<[PresenceSample], void>('samplePresence', (run, { phase }) => {
    if (run.get(still)) {
      run.set(still, false);
      if (phase === 'present') return;
    }
    const next =
      phase === 'mounting'
        ? 'entering'
        : phase === 'present'
          ? 'entered'
          : phase === 'unmounting'
            ? 'leaving'
            : 'closed';
    const previous = run.get(transitionState);
    if (previous === next) return;
    run.set(transitionState, next);
    // 即时过渡只报告终态。已收到开始阶段的定时过渡不重复发出开始事件。
    if (next === 'entering' || (next === 'entered' && previous !== 'entering'))
      run.emit(beforeEnter, undefined);
    if (next === 'entered') run.emit(afterEnter, undefined);
    if (next === 'leaving' || (next === 'closed' && previous !== 'leaving'))
      run.emit(beforeLeave, undefined);
    if (next === 'closed') run.emit(afterLeave, undefined);
  });
  const view = def.view.presence({
    present: target,
    mode: 'transition',
    interrupt: props.interrupt,
    onSample: sample,
  });
  view.configure({ enterDuration, leaveDuration });
  def.lifecycle.onUnmounted(
    def.action('resetPresence', (run) => {
      run.set(still, false);
      run.set(transitionState, 'closed');
    })
  );
  def.expose.value('configurePresentation', (config: TransitionConfig) => {
    requireSetup();
    const leave = config.leaveDuration;
    view.configure({
      enterDuration: config.enterDuration,
      leaveDuration: typeof leave === 'number' ? leave : leave?.get(),
      interrupt: config.interrupt,
    });
  });
  def.expose.method(
    'getPresentationOwner',
    def.action('presentationOwner', () => view.owner().ref)
  );
  // 搜索列表没有冷启动准备阶段，只有进入、离开和两个稳定阶段。
  const controls = { ...view.controls, capturePreparation: (): (() => void) | null => null };
  def.expose.value('controls', controls);
  def.expose.method('enter', def.action('enter', controls.enter));
  def.expose.method('leave', def.action('leave', controls.leave));
  def.expose.method('complete', def.action('complete', controls.complete));
  def.expose.method(
    'capturePreparation',
    def.action('capturePreparation', controls.capturePreparation)
  );
  let retained: boolean | undefined;
  const keep = (read: ReadContext) => {
    if (retained !== undefined)
      view.setPresent(retained || read.get(target) || read.get(isPresent));
  };
  def.observe([target, isPresent], def.action('keepView', keep));
  def.expose.method(
    'retainClosedView',
    def.action('retainClosedView', (run, value: boolean) => {
      retained = value;
      keep(run);
    })
  );
  def.observe(
    props.open,
    def.action('controlPresence', (run) => {
      const input = run.get(props.open);
      if (input.kind === 'present' && bound.read(run) === undefined) {
        if (input.value) controls.enter();
        else controls.leave();
      }
    })
  );
  return { transitionState, isPresent };
}
