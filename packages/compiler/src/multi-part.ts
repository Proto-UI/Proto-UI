/** Node entry for planning shared declarations and pure functions in sibling modules. */
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { ProtoTarget } from './ir.ts';
import {
  hasTargetSharedFunctions,
  loadTargetDeclarationEmitter,
  loadTargetSharedFunctionsEmitter,
  targetDeclarationModule,
} from './target-dispatch.ts';
import {
  planMultiPartSharingWith,
  type MultiPartInput,
  type MultiPartSharingOptions,
  type MultiPartSharingPlan,
} from './multi-part-planner.ts';

export type {
  MultiPartDeclarationSite,
  MultiPartInput,
  MultiPartSharedModule,
  MultiPartPartOptions,
  MultiPartSharingPlan,
  MultiPartSharingOptions,
} from './multi-part-planner.ts';

const environment = {
  normalizeFileName: (fileName: string) => path.normalize(fileName),
  hashOf: (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 8),
  hasTargetSharedFunctions,
  loadTargetDeclarationEmitter,
  loadTargetSharedFunctionsEmitter,
  targetDeclarationModule,
};

/** Keep the Node planner's platform-specific module identities and public API. */
export function planMultiPartSharing(
  inputs: readonly MultiPartInput[],
  target: ProtoTarget,
  options: MultiPartSharingOptions = {}
): Promise<MultiPartSharingPlan> {
  return planMultiPartSharingWith(environment, inputs, target, options);
}
