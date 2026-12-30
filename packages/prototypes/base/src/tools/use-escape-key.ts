import { defineAsHook, type ActionContext, type KeyFacts } from '@proto.ui/core/authoring';

export type EscapeKeyOptions = {
  enabled?: boolean;
  onEscape?: (run: ActionContext, event: KeyFacts) => void;
};

const asEscapeKey = defineAsHook({
  name: 'useEscapeKey',
  setup(def) {
    let enabled = true;
    let onEscape: EscapeKeyOptions['onEscape'];
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('escape', (run, event) => {
        if (enabled && event.key === 'Escape') onEscape?.(run, event);
      })
    );
    return {
      configure(options?: EscapeKeyOptions) {
        if (options?.enabled !== undefined) enabled = options.enabled;
        if (options?.onEscape !== undefined) onEscape = options.onEscape;
      },
    };
  },
});

export function useEscapeKey(options?: EscapeKeyOptions) {
  const handle = asEscapeKey();
  handle.configure(options);
  return handle;
}
