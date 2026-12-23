import { createContextKey, type DefHandle, type RunHandle } from '@proto.ui/core';
import type { ShadcnStyleProps } from '../style-scope';
import { INPUT_SHELL_PAINT_04 } from './paint-context';
// Private visual containment only. Not a semantic Association or another editor state source.
export const INPUT_SHELL_PAINT = createContextKey<{ grouped: true }>('shadcn-input-shell-paint');
export function setupInputShellContainment<
  Props extends ShadcnStyleProps,
  Exposes = Record<string, unknown>,
>(def: DefHandle<Props, Exposes>) {
  const grouped = def.state.bool('insideInputShell', false);
  const sync = (run: RunHandle<Props>) => {
    const grouped04 = (
      run.context.tryRead(INPUT_SHELL_PAINT_04 as never) as
        | { value?: { grouped?: boolean } }
        | undefined
    )?.value?.grouped;
    grouped.set(
      grouped04 === true || run.context.tryRead(INPUT_SHELL_PAINT)?.grouped === true,
      'reason: observe passive input shell paint'
    );
  };
  def.context.trySubscribe(INPUT_SHELL_PAINT, sync);
  def.context.trySubscribe(INPUT_SHELL_PAINT_04 as never, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  return grouped;
}
