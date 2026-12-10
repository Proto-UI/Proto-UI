export const LOCALES = ['en', 'zh-cn'] as const;
export type SiteLocale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: SiteLocale = 'en';

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const acc: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf('=');
    const key = (eqIndex === -1 ? trimmed : trimmed.slice(0, eqIndex)).trim();
    if (!key) continue;
    const rawValue = eqIndex === -1 ? '' : trimmed.slice(eqIndex + 1).trim();
    try {
      acc[key] = decodeURIComponent(rawValue);
    } catch {
      acc[key] = rawValue;
    }
  }
  return acc;
}

export function detectLocale(request: Request): SiteLocale {
  const cookies = parseCookies(request.headers.get('cookie'));
  const preferred = cookies['preferred-locale']?.toLowerCase();
  if (preferred && LOCALES.includes(preferred as SiteLocale)) {
    return preferred as SiteLocale;
  }

  const acceptLanguage = request.headers.get('accept-language') || '';
  const languages = acceptLanguage
    .split(',')
    .map((entry, index) => {
      const [rawLocale = '', ...params] = entry.trim().split(';');
      const locale = rawLocale.trim().toLowerCase();
      if (!locale) return null;
      let quality = 1;
      for (const param of params) {
        const eqIndex = param.indexOf('=');
        if (eqIndex === -1) continue;
        const key = param.slice(0, eqIndex).trim().toLowerCase();
        if (key !== 'q') continue;
        const parsed = Number.parseFloat(param.slice(eqIndex + 1).trim());
        quality = Number.isFinite(parsed) ? parsed : 0;
        break;
      }
      if (!(quality > 0)) return null;
      return { locale, quality, index };
    })
    .filter((entry): entry is { locale: string; quality: number; index: number } => entry !== null)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);

  for (const lang of languages) {
    if (/^zh(?:[-_]|$)/.test(lang.locale)) return 'zh-cn';
    if (/^en(?:[-_]|$)/.test(lang.locale)) return 'en';
  }
  return DEFAULT_LOCALE;
}

const ASSET_PREFIXES = ['/_astro', '/assets', '/api'] as const;

function hasPathPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isAssetPath(pathname: string): boolean {
  if (ASSET_PREFIXES.some((prefix) => hasPathPrefix(pathname, prefix))) return true;
  if (pathname === '/favicon.ico') return true;
  if (pathname === '/robots.txt') return true;
  if (pathname === '/sitemap.xml') return true;
  // If it looks like a file request (/logo.png, /foo.css)
  return /\.[a-z0-9]+$/i.test(pathname);
}

export function isErrorPath(pathname: string): boolean {
  return /^\/(?:404|500)(?:\/|\.html)?$/i.test(pathname);
}

export function resolveLocaleRedirectPath(url: URL, request: Request): string | null {
  const pathname = url.pathname;

  // Let the root page handle locale detection on the client.
  if (pathname === '/') {
    return null;
  }

  if (isAssetPath(pathname) || isErrorPath(pathname)) {
    return null;
  }

  const segmentMatch = pathname.match(/^\/([^/]+)(\/.*)?$/);
  if (segmentMatch) {
    const [, firstSegment = '', rest = ''] = segmentMatch;
    const normalized = firstSegment.toLowerCase();
    if (LOCALES.includes(normalized as SiteLocale)) {
      if (firstSegment === normalized) {
        return null;
      }
      return `/${normalized}${rest}${url.search}`;
    }
  }

  const targetLocale = detectLocale(request);
  return `/${targetLocale}${pathname}${url.search}`;
}
