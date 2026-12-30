import { defineAsHook, type ActionContext, type KeyFacts } from '@proto.ui/core/authoring';

export type EscapeKeyOptions = {
  enabled?: boolean;
  onEscape?: (run: ActionContext, event: KeyFacts) => void;
};

const asEscapeKey = defineAsHook({
  name: 'useEscapeKey',
  setup(def) {
    const config: EscapeKeyOptions = {};
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('escape', (run, event) => {
        if (event.key === 'Escape' && (config.enabled ?? true)) config.onEscape?.(run, event);
      })
    );
    return {
      configure(options?: EscapeKeyOptions) {
        config.enabled = options?.enabled ?? config.enabled;
        config.onEscape = options?.onEscape ?? config.onEscape;
      },
    };
  },
});

export function useEscapeKey(options?: EscapeKeyOptions) {
  const handle = asEscapeKey();
  handle.configure(options);
  return handle;
}
