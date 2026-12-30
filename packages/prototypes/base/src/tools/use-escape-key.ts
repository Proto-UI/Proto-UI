import { defineAsHook, type ActionContext, type KeyFacts } from '@proto.ui/core/authoring';

export type EscapeKeyOptions = {
  enabled?: boolean;
  onEscape?: (run: ActionContext, event: KeyFacts) => void;
};

const asEscapeKey = defineAsHook({
  name: 'useEscapeKey',
  setup(def) {
    const bindings = new Map<string, EscapeKeyOptions>();
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('escape', (run, event) => {
        if (event.key !== 'Escape') return;
        const config = bindings.get('Escape');
        if (config?.enabled ?? true) config?.onEscape?.(run, event);
      })
    );
    return {
      configure(options?: EscapeKeyOptions) {
        const previous = bindings.get('Escape');
        bindings.set('Escape', {
          enabled: options?.enabled ?? previous?.enabled,
          onEscape: options?.onEscape ?? previous?.onEscape,
        });
      },
    };
  },
});

export function useEscapeKey(options?: EscapeKeyOptions) {
  const handle = asEscapeKey();
  handle.configure(options);
  return handle;
}
