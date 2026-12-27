/** Admission checks for the target-independent explicit Root Surface contract. */
import type { ComponentBody, SourceSpan } from '../../ir.ts';
import { rootSurfaceCapabilityIssue } from '../../root-surface.ts';
import type { BodyFail } from './diagnostic.ts';

export function validateBodyRootSurface(
  body: ComponentBody,
  bodySource: SourceSpan | undefined,
  fail: BodyFail
): void {
  const raw = body.rootSurface;
  if (raw === undefined)
    fail(
      'root-surface',
      bodySource,
      'Standalone components require explicit rootSurface metadata.'
    );
  const source =
    raw !== null && typeof raw === 'object' && 'source' in raw
      ? ((raw as { source?: SourceSpan }).source ?? bodySource)
      : bodySource;
  const issue = rootSurfaceCapabilityIssue({
    capabilities: body.capabilities,
    connections: body.connections,
    rootSurface: raw as ComponentBody['rootSurface'],
  });
  if (issue) fail('root-surface', source, issue);
}
