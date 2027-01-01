import type { ReadContext, PresencePath, PresencePathEnd, ReadHandle } from './authoring-types.ts';
import type { DefHandle } from './handles.ts';
import type { PresenceEndpoint } from './presence-presentation.ts';
import type { State } from './state.ts';
import type { PropsBaseType } from '@proto.ui/types';

type PathHost = {
  def: DefHandle<PropsBaseType>;
  sync(compute: (read: ReadContext) => unknown, apply: (value: unknown) => void): void;
};

/**
 * The ends of a presence path as the feedback module takes them. It picks a translation by a State
 * of its own instance, so a handle that picks one gets such a State.
 */
export function createPresencePathEnds(host: PathHost) {
  const sources = new Map<ReadHandle<string>, State<string>>();
  const sourceOf = (handle: ReadHandle<string>) => {
    let source = sources.get(handle);
    if (!source) {
      const state = host.def.state.string(`__presence_path_${sources.size}`, '');
      host.sync(
        (read) => read.get(handle),
        (value) => state.set(value as string, 'reason: presence path')
      );
      sources.set(handle, (source = state));
    }
    return source;
  };
  const end = ({ translate, ...rest }: PresencePathEnd): PresenceEndpoint =>
    translate === undefined
      ? rest
      : {
          ...rest,
          translate:
            'source' in translate
              ? { source: sourceOf(translate.source), cases: translate.cases }
              : translate,
        };
  return ({ closed, entered }: Pick<PresencePath, 'closed' | 'entered'>) => ({
    closed: end(closed),
    entered: end(entered),
  });
}
