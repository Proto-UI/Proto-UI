import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export async function withTempDir<T>(
  prefix: string,
  run: (dir: string) => Promise<T> | T,
  options?: { root?: string }
): Promise<T> {
  const base = options?.root ?? realpathSync(tmpdir());
  const dir = await mkdtemp(path.join(base, prefix));
  try {
    return await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function withTempDirSync<T>(
  prefix: string,
  run: (dir: string) => T,
  options?: { realpath?: boolean; root?: string }
): T {
  const base = options?.root ?? tmpdir();
  const raw = mkdtempSync(path.join(base, prefix));
  const dir = options?.realpath ? realpathSync(raw) : raw;
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
