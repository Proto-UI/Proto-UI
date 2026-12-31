/**
 * The built engines, as one archive.
 *
 *   engines.mjs pack <file>   packs `public/native-preview` and prints the SHA-256
 *   engines.mjs fetch         gets the archive that `engines.json` names, for a build of the site
 *                             on a machine without Flutter and Rust
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = fileURLToPath(new URL('../../', import.meta.url));
const output = join(site, 'public/native-preview');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function pack(file) {
  for (const target of ['flutter', 'gpui'])
    if (!existsSync(join(output, target, 'demos.json')))
      throw new Error(`Build the ${target} engine first.`);
  // The same files make the same archive.
  const order = ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '--numeric-owner'];
  const tar = execFileSync('tar', [...order, '-cf', '-', '-C', output, 'flutter', 'gpui'], {
    maxBuffer: 1 << 30,
  });
  writeFileSync(file, execFileSync('gzip', ['-9n'], { input: tar, maxBuffer: 1 << 30 }));
  console.log(sha256(readFileSync(file)));
}

async function fetchPinned() {
  const pin = JSON.parse(readFileSync(new URL('engines.json', import.meta.url), 'utf8'));
  if (existsSync(output)) return console.log('[native-preview] The site takes the local engines.');
  if (!pin.url) return console.log('[native-preview] engines.json names no engines.');
  const response = await fetch(pin.url);
  if (!response.ok) throw new Error(`${pin.url}: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== pin.sha256) throw new Error(`${pin.url} is not the pinned archive.`);
  const temporary = mkdtempSync(join(tmpdir(), 'native-preview-'));
  try {
    writeFileSync(join(temporary, 'engines.tar.gz'), bytes);
    mkdirSync(output, { recursive: true });
    execFileSync('tar', ['-xzf', join(temporary, 'engines.tar.gz'), '-C', output]);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

const [command, file] = process.argv.slice(2);
if (command === 'pack' && file) pack(file);
else if (command === 'fetch') await fetchPinned();
else throw new Error('Usage: engines.mjs pack <file> | fetch');
