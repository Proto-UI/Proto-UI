import path from 'node:path';
import type { auditUnit, UnitAudit } from './audit.ts';
import { exitStatus, type FailureKind, type UnitDiagnostic } from './compile.ts';
import type { ProtoTarget } from './config.ts';
import { compareOutput } from './outputs.ts';
import { projectPath, type Project } from './project.ts';
import { Session } from './session.ts';

export type CheckStatus = 'fresh' | 'stale' | 'missing' | 'unmanaged' | 'collision' | FailureKind;

export interface CheckedUnit {
  name: string;
  source: string;
  exportName: string;
  target: ProtoTarget;
  /** A Context key or anatomy family that units import, not a unit of the project. */
  shared?: true;
  trustedHostTypes: boolean;
  output: string | null;
  status: CheckStatus;
  diagnostics: UnitDiagnostic[];
  audit?: UnitAudit;
}

export interface CheckOptions {
  audit?: boolean;
}

export interface CheckResult {
  ok: boolean;
  exitCode: 0 | 1 | 2 | 64;
  units: CheckedUnit[];
}

function failureKind(unit: CheckedUnit): FailureKind | undefined {
  switch (unit.status) {
    case 'collision':
    case 'unmanaged':
    case 'configuration':
      return 'configuration';
    case 'unavailable':
      return 'unavailable';
    case 'fresh':
      return unit.audit?.bundleError ? 'compile' : undefined;
    default:
      return 'compile';
  }
}

export async function check(project: Project, options: CheckOptions = {}): Promise<CheckResult> {
  const session = await Session.open(project);
  let audit: typeof auditUnit | undefined;
  const units = await session.plan<CheckedUnit>(
    session.keys(),
    async ({ unit, result, output, previous, failure, respelled }) => {
      const checked: CheckedUnit = {
        source: unit.source,
        exportName: unit.exportName,
        target: unit.target,
        ...session.mark(unit),
        name: result.ok
          ? result.name
          : (unit.name ?? (previous ? path.parse(previous.file).name : unit.exportName)),
        trustedHostTypes: unit.trustedHostTypes,
        output: output ?? (previous ? path.join(project.outDir, previous.file) : null),
        status: failure?.reason ?? failure?.failure ?? 'fresh',
        diagnostics: [
          ...(failure?.diagnostics ?? []),
          ...(result.ok ? (result.warnings ?? []) : []),
        ],
      };
      if (result.ok && options.audit) {
        // Load audit tooling only for a successful unit when the command selected --audit.
        audit ??= (await import('./audit.ts')).auditUnit;
        checked.audit = await audit(
          project,
          unit,
          result.text,
          result.boundExterns ?? [],
          result.shared
        );
        if (checked.audit.bundleError)
          checked.diagnostics.push({
            code: 'audit',
            category: 'bundle',
            message: checked.audit.bundleError,
          });
      }
      if (result.ok && output !== null && !failure) {
        try {
          checked.status = respelled ? 'stale' : await compareOutput(output, result.text);
        } catch (error) {
          checked.status = 'compile';
          checked.diagnostics.push({
            code: 'output',
            category: 'output',
            message: `Cannot read ${projectPath(project.root, output)}: ${error instanceof Error ? error.message : String(error)}`,
          });
          return {
            value: checked,
            outputFailure: { failure: 'compile' as const, diagnostics: checked.diagnostics },
          };
        }
      }
      return { value: checked };
    },
    options.audit
  );
  const exitCode = exitStatus(units.map(failureKind));
  return { ok: exitCode === 0, exitCode, units };
}
