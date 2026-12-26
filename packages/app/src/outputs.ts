import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Seen } from './compile.ts';

/** The file in `outDir` that lists what the tool wrote there. */
export const RECORD_FILE = '.pui-outputs.json';

export interface RecordEntry {
  /** File name inside `outDir`. */
  file: string;
  /** Source path relative to the project root. */
  source: string;
  export: string;
  target: string;
  /** A declaration that units share, which stays while any of them can still import it. */
  shared?: true;
}

async function existing(file: string): Promise<Buffer | undefined> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function compareOutput(
  file: string,
  text: string
): Promise<'fresh' | 'stale' | 'missing'> {
  const bytes = await existing(file);
  if (bytes === undefined) return 'missing';
  return bytes.equals(Buffer.from(text, 'utf8')) ? 'fresh' : 'stale';
}

/** Replace `destination` in one rename, and leave it alone when the bytes already match:
 * a host's file watcher then fires only for a real change and never reads half a file.
 * `respelled` is the same file under another spelling, on a volume that ignores case. */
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
    await rename(temporary, respelled ?? destination);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  if (respelled !== undefined) await respell(respelled, destination);
  return 'written';
}

/** Give the file at `held` the spelling of `destination`. The new bytes are already
 * there, so a failure leaves a current file under the old name and loses nothing. */
async function respell(held: string, destination: string): Promise<void> {
  const directory = path.dirname(destination);
  const wanted = path.basename(destination);
  // macOS and Windows change the spelling in this one rename, and the file never leaves.
  await rename(held, destination);
  if ((await readdir(directory)).includes(wanted)) return;
  // A volume that takes the two spellings for one name did nothing. There the file has
  // to leave its name for a moment, and it goes back if the new name cannot be taken.
  const aside = path.join(directory, `.pui-${randomUUID()}.tmp`);
  await rename(held, aside);
  try {
    await rename(aside, destination);
  } catch (error) {
    await rename(aside, held);
    throw error;
  }
}

/** Return what prevented adoption. Watch must compare the same bytes that caused the
 * refusal, even if the file is replaced before its directory is watched. */
export async function occupied(destination: string, text: string): Promise<Seen | undefined> {
  let link;
  try {
    link = await lstat(destination);
  } catch (error) {
    // The caller found an entry during its spelling check. Keep the refusal and let
    // the registration scan detect a disappearance between that check and this one.
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? { present: true } : {};
  }
  const symbolicLink = link.isSymbolicLink();
  const info = symbolicLink ? await stat(destination).catch(() => undefined) : link;
  const blocked: Seen = {
    file: info?.isFile() ?? false,
    directory: info?.isDirectory() ?? false,
    present: true,
    symbolicLink,
  };
  if (!link.isFile()) return blocked;
  let bytes;
  try {
    bytes = await existing(destination);
  } catch {
    return blocked;
  }
  if (!bytes) return blocked;
  if (bytes.equals(Buffer.from(text, 'utf8'))) return undefined;
  blocked.sha256 = createHash('sha256').update(bytes).digest('hex');
  return blocked;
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
