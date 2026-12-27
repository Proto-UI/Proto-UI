/** Lower explicit authored Root Surface metadata into the target-independent Component IR. */
import { normalizeRootSurfaceContract, rootSurfaceIssue } from '@proto.ui/core/internal';
import { DIAGNOSTIC_CODES } from '../diagnostic-catalog.ts';
import type * as IR from '../ir.ts';
import { pick, rejectSource, type ProducerHost } from './context.ts';

export function lowerRootSurface(
  host: ProducerHost,
  decl: unknown,
  call: Parameters<ProducerHost['at']>[2]
): {
  readonly source: Parameters<ProducerHost['setupOptions']>[2];
  readonly contract: IR.RootSurfaceIR;
} {
  const raw = pick(decl, 'rootSurface');
  const source = host.at(decl, 'rootSurface', call);
  if (raw === undefined)
    rejectSource(
      DIAGNOSTIC_CODES.rootSurface,
      'root-surface',
      source,
      'Standalone prototypes require explicit rootSurface metadata.'
    );
  const issue = rootSurfaceIssue(raw);
  if (issue) rejectSource(DIAGNOSTIC_CODES.rootSurface, 'root-surface', source, issue);
  let contract;
  try {
    contract = normalizeRootSurfaceContract(raw);
  } catch (error) {
    rejectSource(
      DIAGNOSTIC_CODES.rootSurface,
      'root-surface',
      source,
      error instanceof Error ? error.message.replace(/^\[RootSurface\] /, '') : String(error)
    );
  }
  return {
    source,
    contract: {
      ...contract,
      source: host.spanOf(source),
    },
  };
}
