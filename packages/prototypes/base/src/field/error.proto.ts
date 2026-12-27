import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { FIELD_CONTEXT, FIELD_FAMILY } from './authoring';

export interface FieldErrorHookResult {
  readonly invalid: StateHandle<boolean>;
  readonly hidden: StateHandle<boolean>;
  readonly message: StateHandle<string>;
}

export const asFieldError: AsHook<FieldErrorHookResult> = defineAsHook<FieldErrorHookResult>({
  name: 'as-field-error',
  setup(def) {
    def.anatomy.claim(FIELD_FAMILY, { role: 'error' });
    const props = def.props.define({
      message: { type: 'string', default: '', empty: 'fallback' },
      keepMounted: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const invalid = def.state.define<boolean>('invalid', { initialize: () => false });
    const hidden = def.state.define<boolean>('hidden', { initialize: () => true });
    const message = def.state.define<string>('message', { initialize: () => '' });
    const context = def.context.consume(FIELD_CONTEXT);
    const sync = def.action('syncError', (run) => {
      const field = run.get(context);
      const override = run.get(props.message);
      run.set(invalid, field.invalid);
      run.set(hidden, !field.invalid);
      run.set(message, override !== '' ? override : field.errorMessage);
    });
    def.observe([context, props.message], sync);
    def.lifecycle.onCreated(sync);
    def.expose.state('hidden', hidden);
    def.expose.state('message', message);
    // 宿主按注册顺序通知，invalid 的订阅者必须能读到本次提交的文本和可见性。
    def.expose.state('invalid', invalid);
    const a11y = asAccessible();
    a11y.part(FIELD_FAMILY, { key: 'error' });
    a11y.state('hidden', hidden);
    const present = def.derive(
      'present',
      (read) => read.get(props.keepMounted) || read.get(invalid)
    );
    def.view.presence({ present, mode: 'immediate' });
    def.rule({ when: (read) => read.get(hidden), style: tw('hidden') });
    return { invalid, hidden, message };
  },
  projectHandle(captured, result) {
    const message = captured.getState?.('message') as {
      get(): string;
      watch(callback: (run: { update(): void }, event: { type: string }) => void): void;
    };
    message.watch((run, event) => {
      if (event.type === 'next') run.update();
    });
    return { ...result, render: () => message.get() };
  },
});
const fieldError = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-field-error',
  setup() {
    const { message } = asFieldError();
    return (r) => r.get(message);
  },
});
export default fieldError;
