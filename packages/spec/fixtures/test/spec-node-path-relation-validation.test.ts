import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { loadSpecLifecyclePlan, loadSpecWorkspaceFromDirectory } from '@proto.ui/spec-engine/node';
import { describe, expect, it } from 'vitest';

describe('Spec engine path and relation validation', () => {
  it('blocks symlink note escapes while admitting ..-prefixed filenames inside specDir', async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), 'proto-ui-spec-notes-'));
    const specDir = path.join(base, 'spec');
    const outsideFile = path.join(base, 'secret.md');
    await mkdir(specDir, { recursive: true });
    await writeFile(outsideFile, 'outside\n', 'utf8');
    await writeFile(path.join(specDir, '..notes.md'), 'valid leading dot-dot filename\n', 'utf8');
    await symlink(outsideFile, path.join(specDir, 'escaped.md'));

    try {
      await writeFile(
        path.join(specDir, 'C-VALID-0001.yaml'),
        JSON.stringify({
          id: 'C-VALID-0001',
          type: 'contract',
          title: 'Valid double-dot note',
          status: 'draft',
          since: '0.1.0',
          notes: '..notes.md',
        })
      );
      await writeFile(
        path.join(specDir, 'C-ESCAPE-0001.yaml'),
        JSON.stringify({
          id: 'C-ESCAPE-0001',
          type: 'contract',
          title: 'Escaped symlink note',
          status: 'draft',
          since: '0.1.0',
          notes: 'escaped.md',
        })
      );

      const loaded = await loadSpecWorkspaceFromDirectory(specDir);
      expect(loaded.issues).toEqual([
        {
          filePath: path.join(specDir, 'C-ESCAPE-0001.yaml'),
          message: 'Notes path must stay inside the spec directory: escaped.md',
        },
      ]);

      // Reaching specDir through a symlinked ancestor (like macOS /var -> /private/var)
      // must still admit in-root ..-prefixed notes while rejecting symlink escapes.
      const aliasRoot = path.join(base, 'alias');
      await symlink(specDir, aliasRoot);
      const viaSymlink = await loadSpecWorkspaceFromDirectory(aliasRoot);
      expect(viaSymlink.issues).toEqual([
        {
          filePath: path.join(aliasRoot, 'C-ESCAPE-0001.yaml'),
          message: 'Notes path must stay inside the spec directory: escaped.md',
        },
      ]);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it('admits ..-prefixed evidence filenames inside repoRoot in loadSpecLifecyclePlan', async () => {
    const repoRoot = await mkdtemp(path.join(os.tmpdir(), 'proto-ui-spec-plan-'));
    try {
      await mkdir(path.join(repoRoot, 'internal/releases/0.3.0'), { recursive: true });
      await writeFile(path.join(repoRoot, '..evidence.md'), 'ok\n', 'utf8');
      await writeFile(
        path.join(repoRoot, 'internal/releases/0.3.0/lifecycle-dispositions.json'),
        JSON.stringify({
          schemaVersion: 1,
          version: '0.3.0',
          slices: [
            {
              id: 'S-1',
              title: 'Slice 1',
              entities: ['C-FOO-0001'],
              disposition: 'remain-draft',
              rationale: 'Tracked for test',
              evidence: ['..evidence.md'],
            },
          ],
        })
      );
      const plan = await loadSpecLifecyclePlan(repoRoot, '0.3.0');
      expect(plan?.slices).toHaveLength(1);
    } finally {
      await rm(repoRoot, { recursive: true, force: true });
    }
  });

  it('detects prototype inheritance cycles and caps relation end by source removedSince', async () => {
    const specDir = await mkdtemp(path.join(os.tmpdir(), 'proto-ui-spec-cycles-'));
    try {
      await writeFile(
        path.join(specDir, 'P-A.yaml'),
        JSON.stringify({
          id: 'P-A',
          type: 'prototype',
          title: 'Proto A',
          status: 'draft',
          since: '0.1.0',
          inherits: { prototypes: [{ id: 'P-B' }] },
        })
      );
      await writeFile(
        path.join(specDir, 'P-B.yaml'),
        JSON.stringify({
          id: 'P-B',
          type: 'prototype',
          title: 'Proto B',
          status: 'draft',
          since: '0.1.0',
          inherits: { prototypes: [{ id: 'P-A' }] },
        })
      );
      await writeFile(
        path.join(specDir, 'C-OLD-TARGET-0001.yaml'),
        JSON.stringify({
          id: 'C-OLD-TARGET-0001',
          type: 'contract',
          title: 'Removed target',
          status: 'removed',
          since: '0.1.0',
          removedSince: '0.2.0',
        })
      );
      await writeFile(
        path.join(specDir, 'C-OLD-SOURCE-0001.yaml'),
        JSON.stringify({
          id: 'C-OLD-SOURCE-0001',
          type: 'contract',
          title: 'Removed source',
          status: 'removed',
          since: '0.1.0',
          removedSince: '0.2.0',
          dependsOn: { contracts: [{ id: 'C-OLD-TARGET-0001' }] },
        })
      );

      const loaded = await loadSpecWorkspaceFromDirectory(specDir);
      expect(loaded.issues.map((i) => i.message)).toEqual([
        'Prototype inheritance cycle detected: P-A -> P-B -> P-A.',
      ]);
    } finally {
      await rm(specDir, { recursive: true, force: true });
    }
  });

  it('rejects empty/inverted relation bounds when target.since is omitted or starts at/after source removedSince', async () => {
    const specDir = await mkdtemp(path.join(os.tmpdir(), 'proto-ui-spec-rel-bounds-'));
    try {
      await writeFile(
        path.join(specDir, 'C-TARGET-0001.yaml'),
        JSON.stringify({
          id: 'C-TARGET-0001',
          type: 'contract',
          title: 'Target contract',
          status: 'active',
          since: '0.1.0',
        })
      );
      await writeFile(
        path.join(specDir, 'C-IMPLICIT-INVERTED-0001.yaml'),
        JSON.stringify({
          id: 'C-IMPLICIT-INVERTED-0001',
          type: 'contract',
          title: 'Relation until <= implicit source since',
          status: 'draft',
          since: '0.2.0',
          dependsOn: {
            contracts: [
              { id: 'C-TARGET-0001', until: '0.2.0' },
              { id: 'C-TARGET-0001', until: '0.1.0' },
            ],
          },
        })
      );
      await writeFile(
        path.join(specDir, 'C-AFTER-REMOVAL-0001.yaml'),
        JSON.stringify({
          id: 'C-AFTER-REMOVAL-0001',
          type: 'contract',
          title: 'Relation starts at or after source removedSince',
          status: 'removed',
          since: '0.1.0',
          removedSince: '0.2.0',
          dependsOn: {
            contracts: [
              { id: 'C-TARGET-0001', since: '0.2.0' },
              { id: 'C-TARGET-0001', since: '0.3.0' },
            ],
          },
        })
      );
      await writeFile(
        path.join(specDir, 'C-IMPLICIT-AT-REMOVAL-0001.yaml'),
        JSON.stringify({
          id: 'C-IMPLICIT-AT-REMOVAL-0001',
          type: 'contract',
          title: 'Implicit relation on source removed at introduction',
          status: 'removed',
          since: '0.2.0',
          removedSince: '0.2.0',
          dependsOn: {
            contracts: [{ id: 'C-TARGET-0001' }],
          },
        })
      );
      await writeFile(
        path.join(specDir, 'C-VALID-WINDOW-0001.yaml'),
        JSON.stringify({
          id: 'C-VALID-WINDOW-0001',
          type: 'contract',
          title: 'Valid bounded relation',
          status: 'removed',
          since: '0.1.0',
          removedSince: '0.3.0',
          dependsOn: {
            contracts: [{ id: 'C-TARGET-0001', since: '0.1.0', until: '0.2.0' }],
          },
        })
      );

      const loaded = await loadSpecWorkspaceFromDirectory(specDir);
      expect(loaded.issues.map((i) => i.message)).toEqual([
        'C-AFTER-REMOVAL-0001 dependsOn.contracts relation to C-TARGET-0001 starts at or after the source removal version.',
        'C-AFTER-REMOVAL-0001 dependsOn.contracts relation to C-TARGET-0001 starts at or after the source removal version.',
        'C-IMPLICIT-AT-REMOVAL-0001 dependsOn.contracts relation to C-TARGET-0001 starts at or after the source removal version.',
        'C-IMPLICIT-INVERTED-0001 dependsOn.contracts relation to C-TARGET-0001 has until <= since.',
        'C-IMPLICIT-INVERTED-0001 dependsOn.contracts relation to C-TARGET-0001 has until <= since.',
      ]);
    } finally {
      await rm(specDir, { recursive: true, force: true });
    }
  });
});
