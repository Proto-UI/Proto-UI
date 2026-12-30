import type {
  ActionContext,
  AsHook,
  Definition,
  PropHandle,
  Presence,
  StateHandle,
} from '@proto.ui/core/authoring';
import { createBehaviorInstaller } from '../behaviors/behavior-installer';

export type OpenStateInputs = {
  prop?: string;
  defaultProp?: string;
  stateKey?: string;
};

export type OpenStateOptions = OpenStateInputs & {
  disabledProp?: string;
  exposeStateKey?: string;
  exposeOpenMethodKey?: string;
  exposeCloseMethodKey?: string;
  exposeToggleMethodKey?: string;
  requestOpen?: (run: ActionContext, nextOpen: boolean, reason: string) => void;
};

export type OpenStateHandles = {
  open: StateHandle<boolean>;
  controlled: PropHandle<Presence<boolean>>;
  disabled: PropHandle<boolean>;
};
type OpenMethod = { kind: 'method'; fn: (reason?: string) => void };
export type OpenStateHookResult = AsHook<OpenStateHandles> extends () => infer Result
  ? Result
  : never;

export type OpenStateExposes = {
  open: AsHook<OpenStateHandles> extends () => { stateHandles?: { open: infer S } }
    ? S
    : StateHandle<boolean>;
  openDropdown: OpenMethod;
  close: OpenMethod;
  toggle: OpenMethod;
};

const installOpenState = createBehaviorInstaller<OpenStateHandles>('useOpenState');

/** 只声明输入与初始状态。组合方自行决定如何同步受控值和公开操作。 */
export function setupOpenState(def: Definition, options: OpenStateInputs = {}) {
  const prop = options.prop ?? 'open';
  const defaultProp = options.defaultProp ?? 'defaultOpen';
  const input = def.props.define({
    [prop]: { type: 'boolean', optional: true, empty: 'fallback' },
  })[prop]!;
  const initial = def.props.define({
    [defaultProp]: { type: 'boolean', default: false, empty: 'fallback' },
  })[defaultProp]!;
  const open = def.state.define<boolean>(options.stateKey ?? 'open', {
    initialize(read) {
      const controlled = read.get(input);
      return controlled.kind === 'present' ? controlled.value : read.get(initial);
    },
  });
  return { open, input };
}

export function useOpenState(options: OpenStateOptions = {}) {
  const disabledProp = options.disabledProp ?? 'disabled';
  const requestOpen = options.requestOpen;
  return installOpenState((def) => {
    const { open, input: controlled } = setupOpenState(def, options);
    const disabled = def.props.define({
      [disabledProp]: { type: 'boolean', default: false, empty: 'fallback' },
    })[disabledProp]!;
    def.observe(
      [controlled, disabled],
      def.action('syncControlledOpen', (run) => {
        const input = run.get(controlled);
        if (input.kind === 'present') run.set(open, input.value);
      })
    );
    const request = (run: ActionContext, next: boolean, reason: string) => {
      if (typeof requestOpen === 'function') requestOpen(run, next, reason);
      else run.set(open, next);
    };
    def.expose.state(options.exposeStateKey ?? 'open', open);
    def.expose.action(
      options.exposeOpenMethodKey ?? 'openDropdown',
      def.action<[reason?: string], void>('openNow', (run, reason) => {
        request(run, true, reason ?? 'reason: useOpenState.openNow');
      })
    );
    def.expose.action(
      options.exposeCloseMethodKey ?? 'close',
      def.action<[reason?: string], void>('close', (run, reason) => {
        request(run, false, reason ?? 'reason: useOpenState.close');
      })
    );
    def.expose.action(
      options.exposeToggleMethodKey ?? 'toggle',
      def.action<[reason?: string], void>('toggle', (run, reason) => {
        request(run, !run.get(open), reason ?? 'reason: useOpenState.toggle');
      })
    );
    return { open, controlled, disabled };
  });
}
