import {
  defineAsHook,
  type ActionContext,
  type AsHook,
  type PropHandle, type Presence, type StateHandle,
} from '@proto.ui/core/authoring';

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

export type OpenStateHandles = { open: StateHandle<boolean>; controlled: PropHandle<Presence<boolean>>; disabled: PropHandle<boolean> };
type OpenMethod = { kind: 'method'; fn: (reason?: string) => void };
export type OpenStateExposes = {
  open: AsHook<OpenStateHandles> extends () => { stateHandles?: { open: infer S } }
    ? S
    : StateHandle<boolean>;
  openDropdown: OpenMethod;
  close: OpenMethod;
  toggle: OpenMethod;
};

function createOpenState(options: OpenStateOptions) {
  const prop = options.prop ?? 'open';
  const defaultProp = options.defaultProp ?? 'defaultOpen';
  const disabledProp = options.disabledProp ?? 'disabled';
  const requestOpen = options.requestOpen;
  return defineAsHook({
    name: 'useOpenState',
    setup(def) {
      const controlled = def.props.define({
        [prop]: { type: 'boolean', optional: true, empty: 'fallback' },
      })[prop]!;
      const defaults = def.props.define({
        [defaultProp]: { type: 'boolean', default: false, empty: 'fallback' },
        [disabledProp]: { type: 'boolean', default: false, empty: 'fallback' },
      });
      const initial = defaults[defaultProp]!;
      const disabled = defaults[disabledProp]!;
      const open = def.state.define<boolean>(options.stateKey ?? 'open', {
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
    },
  });
}

// 名称和请求回调由当前 owner 首次安装时决定。实际声明仍由调用者直接安装，保留子级捕获。
const asOpenDeclarations = defineAsHook({
  name: 'openStateDeclarations',
  setup() {
    return { hooks: new Map<string, AsHook<OpenStateHandles>>() };
  },
});

export function useOpenState(options: OpenStateOptions = {}) {
  const { hooks } = asOpenDeclarations();
  if (!hooks.has('open')) hooks.set('open', createOpenState(options));
  return hooks.get('open')!();
}
