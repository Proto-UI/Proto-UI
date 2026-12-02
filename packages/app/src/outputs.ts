import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

/** The file in `outDir` that lists what the tool wrote there. */
export const RECORD_FILE = '.pui-outputs.json';

export interface RecordEntry {
  /** File name inside `outDir`. */
  file: string;
  /** Source path relative to the project root. */
  source: string;
  export: string;
  target: string;
}

async function existing(file: string): Promise<Buffer | undefined> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Replace `destination` in one rename, and leave it alone when the bytes already match:
 * a host's file watcher then fires only for a real change and never reads half a file.
 * `respelled` is the same file under another spelling, on a volume that ignores case. It
 * leaves when the new bytes are ready, so that the file is created under this name. */
export async function publish(
  destination: string,
  text: string,
  respelled?: string
): Promise<'written' | 'unchanged'> {
  const bytes = Buffer.from(text, 'utf8');
  if (respelled === undefined && (await existing(destination))?.equals(bytes)) return 'unchanged';
  const directory = path.dirname(destination);
  await mkdir(directory, { recursive: true });
  const temporary = path.join(directory, `.pui-${randomUUID()}.tmp`);
  try {
    const file = await open(temporary, 'wx');
    try {
      await file.writeFile(bytes);
    } finally {
      await file.close();
    }
    if (respelled !== undefined) await rm(respelled);
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return 'written';
}

/** True when something other than these bytes is at `destination`. */
export async function occupied(destination: string, text: string): Promise<boolean> {
  try {
    return !(await readFile(destination)).equals(Buffer.from(text, 'utf8'));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

function isEntry(value: unknown): value is RecordEntry {
  if (value === null || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.file === 'string' &&
    // Only a plain file name in outDir can be deleted later.
    entry.file === path.basename(entry.file) &&
    entry.file !== '' &&
    entry.file !== '.' &&
    entry.file !== '..' &&
    entry.file !== RECORD_FILE &&
    typeof entry.source === 'string' &&
    typeof entry.export === 'string' &&
    typeof entry.target === 'string'
  );
}

/** Entries of a missing or unreadable record are unknown, so nothing is deleted for them. */
export async function readRecord(outDir: string): Promise<RecordEntry[]> {
  try {
    const document = JSON.parse((await readFile(path.join(outDir, RECORD_FILE))).toString('utf8'));
    return Array.isArray(document?.outputs) ? document.outputs.filter(isEntry) : [];
  } catch {
    return [];
  }
}

export async function writeRecord(outDir: string, entries: readonly RecordEntry[]): Promise<void> {
  const record = path.join(outDir, RECORD_FILE);
  if (!entries.length) {
    await rm(record, { force: true });
    return;
  }
  const outputs = [...entries].sort((a, b) =>
    a.file !== b.file
      ? a.file < b.file
        ? -1
        : 1
      : a.source < b.source
        ? -1
        : a.source > b.source
          ? 1
          : 0
  );
  await publish(record, `${JSON.stringify({ version: 1, outputs }, null, 2)}\n`);
}
