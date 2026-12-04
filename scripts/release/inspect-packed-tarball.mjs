import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Read identity using the installed npm tarball parser, not the pack manifest.
 * The caller must use the release runner's pinned npm for both this inspection
 * and future upload. This runs offline without config, credentials or scripts.
 */
export function inspectPackedTarball(bytes) {
  const root = mkdtempSync(join(tmpdir(), 'proto-inspect-tarball-'));
  try {
    for (const name of ['user.npmrc', 'global.npmrc']) writeFileSync(join(root, name), '');
    writeFileSync(join(root, 'archive.tgz'), bytes);
    const output = execFileSync(
      'npm',
      [
        'pack',
        './archive.tgz',
        '--json',
        '--dry-run',
        '--offline',
        '--ignore-scripts',
        '--cache',
        join(root, 'cache'),
        '--userconfig',
        join(root, 'user.npmrc'),
        '--globalconfig',
        join(root, 'global.npmrc'),
      ],
      {
        cwd: root,
        env: { PATH: process.env.PATH, HOME: root },
        encoding: 'utf8',
        // npm reads its own module tree on every invocation. Two dispatched CI
        // runs killed this offline inspection at exactly the old 15s bound
        // (`spawnSync npm ETIMEDOUT` after 15055ms and 15347ms) while the
        // assertions themselves were never reached. The bound only limits how
        // long a cold npm start may take.
        timeout: 60000,
        maxBuffer: 16 * 1024 * 1024,
      }
    );
    const metadata = JSON.parse(output);
    const [row] = metadata;
    if (
      metadata.length !== 1 ||
      row?.files?.filter(({ path }) => path === 'package.json').length !== 1
    ) {
      throw new Error('Expected one embedded package manifest');
    }
    return { name: row.name, version: row.version, integrity: row.integrity };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
