import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Include the build graph as a conservative inventory, even when LTO drops code.
// Many crates carry the same Apache text, so group identical files.
export function writeNotices(cwd, triple, root, out) {
  const { packages } = JSON.parse(
    execFileSync(
      'cargo',
      ['metadata', '--locked', '--offline', '--format-version', '1', '--filter-platform', triple],
      { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
    )
  );
  const sections = [
    'Proto UI GPUI preview\n' + readFileSync(join(root, 'LICENSE'), 'utf8'),
    'Geist Variable\n' +
      readFileSync(join(root, 'apps/www/src/styles/assets/font/geist/OFL.txt'), 'utf8'),
    'Rust registry packages and declared licenses',
  ];
  const notices = new Map();
  for (const pkg of packages) {
    if (!pkg.source) continue;
    const name = pkg.name + ' ' + pkg.version;
    sections.push([name, pkg.license, pkg.repository].filter(Boolean).join(' · '));
    const dir = dirname(pkg.manifest_path);
    for (const file of readdirSync(dir, { withFileTypes: true })) {
      if (!file.isFile() || !/^(license|notice|copying|copyright|unlicense)/i.test(file.name))
        continue;
      const text = readFileSync(join(dir, file.name), 'utf8').trim();
      if (!notices.has(text)) notices.set(text, []);
      notices.get(text).push(name);
    }
  }
  for (const [text, names] of notices) sections.push('', names.join(', '), '', text);
  writeFileSync(join(out, 'licenses.txt'), sections.join('\n') + '\n');
}
