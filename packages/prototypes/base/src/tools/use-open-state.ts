import { defineAsHook, type ActionContext, type StateHandle } from '@proto.ui/core/authoring';

export type OpenStateOptions = {
  prop?: string;
  defaultProp?: string;
  disabledProp?: string;
  stateKey?: string;
  exposeStateKey?: string;
  exposeOpenMethodKey?: string;
  exposeCloseMethodKey?: string;
  exposeToggleMethodKey?: string;
  requestOpen?: (run: ActionContext, nextOpen: boolean, reason: string) => void;
};

export type OpenStateHandles = { open: StateHandle<boolean> };
type OpenMethod = { kind: 'method'; fn: (reason?: string) => void };
export type OpenStateExposes = {
  open: NonNullable<ReturnType<typeof useOpenState>['stateHandles']>['open'];
  openDropdown: OpenMethod;
  close: OpenMethod;
  toggle: OpenMethod;
};

type Names = Required<Omit<OpenStateOptions, 'requestOpen'>>;

function createOpenState(names: Names) {
  return defineAsHook({
    name: 'useOpenState',
    setup(def) {
      const controlled = def.props.define({
        [names.prop]: { type: 'boolean', optional: true, empty: 'fallback' },
      })[names.prop]!;
      const defaults = def.props.define({
        [names.defaultProp]: { type: 'boolean', default: false, empty: 'fallback' },
        [names.disabledProp]: { type: 'boolean', default: false, empty: 'fallback' },
      });
      const initial = defaults[names.defaultProp]!;
      const disabled = defaults[names.disabledProp]!;
      const open = def.state.define<boolean>(names.stateKey, {
        initialize(read) {
          const input = read.get(controlled);
          return input.kind === 'present' ? input.value : read.get(initial);
        },
      });
      def.observe(
        [controlled, disabled],
        def.action('syncControlledOpen', (run) => {
          const input = run.get(controlled);
          if (input.kind === 'present') run.set(open, input.value);
        })
      );
      let owner: OpenStateOptions['requestOpen'];
      let configured = false;
      const request = (run: ActionContext, next: boolean, reason: string) => {
        if (owner) owner(run, next, reason);
        else run.set(open, next);
      };
      def.expose.state(names.exposeStateKey, open);
      def.expose.action(
        names.exposeOpenMethodKey,
        def.action<[reason?: string], void>('openNow', (run, reason) => {
          request(run, true, reason ?? 'reason: useOpenState.openNow');
        })
      );
      def.expose.action(
        names.exposeCloseMethodKey,
        def.action<[reason?: string], void>('close', (run, reason) => {
          request(run, false, reason ?? 'reason: useOpenState.close');
        })
      );
      def.expose.action(
        names.exposeToggleMethodKey,
        def.action<[reason?: string], void>('toggle', (run, reason) => {
          request(run, !run.get(open), reason ?? 'reason: useOpenState.toggle');
        })
      );
      return {
        open,
        configure(requestOpen: OpenStateOptions['requestOpen']) {
          if (configured) return;
          configured = true;
          owner = requestOpen;
        },
      };
    },
  });
}

// 只按声明名称复用 hook，回调和状态都归每个实例所有。
const declarations = new Map<string, ReturnType<typeof createOpenState>>();

export function useOpenState(options: OpenStateOptions = {}) {
  const names = {
    prop: options.prop ?? 'open',
    defaultProp: options.defaultProp ?? 'defaultOpen',
    disabledProp: options.disabledProp ?? 'disabled',
    stateKey: options.stateKey ?? 'open',
    exposeStateKey: options.exposeStateKey ?? 'open',
    exposeOpenMethodKey: options.exposeOpenMethodKey ?? 'openDropdown',
    exposeCloseMethodKey: options.exposeCloseMethodKey ?? 'close',
    exposeToggleMethodKey: options.exposeToggleMethodKey ?? 'toggle',
  };
  const key = JSON.stringify(names);
  let install = declarations.get(key);
  if (!install) {
    install = createOpenState(names);
    declarations.set(key, install);
  }
  const handle = install();
  handle.configure(options.requestOpen);
  return handle;
}
