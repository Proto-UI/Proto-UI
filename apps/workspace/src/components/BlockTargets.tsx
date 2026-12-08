import { parseSpecBlockTarget } from '@proto.ui/spec-schema';

import type { UiText } from '../i18n';

function parseBlockTargetSafe(target: string) {
  try {
    return parseSpecBlockTarget(target);
  } catch {
    return null;
  }
}

export function BlockTargets(props: {
  targets: string[];
  entityIdSet: ReadonlySet<string>;
  t: UiText;
  onSelectEntity(id: string): void;
}) {
  if (!props.targets.length) return null;

  return (
    <ul className="block-targets">
      {props.targets.map((target, index) => {
        const block = parseBlockTargetSafe(target);
        return (
          <li key={`${target}:${index}`}>
            {block ? (
              <>
                <span>{props.t.blockKinds[block.kind]}: </span>
                {props.entityIdSet.has(block.entityId) ? (
                  <button type="button" onClick={() => props.onSelectEntity(block.entityId)}>
                    {block.entityId}
                  </button>
                ) : (
                  <span>{block.entityId}</span>
                )}
                {block.kind !== 'activation' ? <code>#{block.targetId}</code> : null}
              </>
            ) : (
              <span>
                {props.t.unclassified}: {target}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
