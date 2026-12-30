import type { ActionContext, KeyFacts } from '@proto.ui/core/authoring';
import { createBehaviorInstaller } from '../behaviors/behavior-installer';

export type EscapeKeyOptions = {
  enabled?: boolean;
  onEscape?: (run: ActionContext, event: KeyFacts) => void;
};

const installEscapeKey = createBehaviorInstaller<{
  configure(options?: EscapeKeyOptions): void;
}>('useEscapeKey');

export function useEscapeKey(options?: EscapeKeyOptions) {
  const handle = installEscapeKey((def) => {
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
  });
  handle.configure(options);
  return handle;
}
