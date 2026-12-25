import type { ProtoDiagnostic, ProtoSourceClosure } from '../../src/frontend.ts';
import type { ComponentIR } from '../../src/ir.ts';
import type { ComponentProduction } from '../../src/producer.ts';

export type ProducedAuthoringResult = {
  status: 'produced';
  component: ComponentIR;
  diagnostics: ProtoDiagnostic[];
  sourceClosure: ProtoSourceClosure;
  sourceProject: { file: string; sha256: string };
};

export type AuthoringResult = ComponentProduction & {
  sourceProject: { file: string; sha256: string };
};

export function authoredSource(
  fileName: string,
  publicName?: string,
  exportName?: string
): AuthoringResult;
export function authoredContextSource(): AuthoringResult;
export function authoredContextCommitSource(): AuthoringResult;
export function authoredContextNoteSource(): AuthoringResult;
export function authoredKeyedTaskSource(): AuthoringResult;
export function authoredRovingSource(name?: string, publicName?: string): AuthoringResult;
export function authoredHostBinding(name: string): AuthoringResult;
export function authoredTaskPolicySource(): AuthoringResult;
export function authoredVueTaskPolicySource(): AuthoringResult;
export function authoredPairSource(): AuthoringResult;
export function authoredSyncRetirementSource(): AuthoringResult;
export function authoredBadgeSource(): ProducedAuthoringResult;
export function authoredEqualsSource(): AuthoringResult;
export function authoredUtf16OrderSource(): AuthoringResult;
export function authoredBidiTextSource(): AuthoringResult;
export function authoredTransitionSource(): AuthoringResult;
export function authoredCreatedSource(): AuthoringResult;
export function authoredControlledSwitchSource(): ProducedAuthoringResult;
export function authoredShelfSource(): ProducedAuthoringResult;
export function authoredFlutterCompositeSource(): ProducedAuthoringResult;
export function authoredContextRelaySource(): AuthoringResult;
export function authoredContextTaskSource(): AuthoringResult;
