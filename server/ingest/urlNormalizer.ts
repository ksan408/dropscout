export const TRACKING_PARAM_EXACT = new Set<string>([
  'fbclid',
  'gclid',
  'yclid',
  'dclid',
  'msclkid',
  'ref',
  'tag',
  'affid',
  'affiliate',
  'ascsubtag',
  'irclickid',
  'irgwc',
  'clickid',
  'linkcode',
  'linkid',
  'spm',
  'igshid',
  'si',
]);

export const TRACKING_PARAM_PREFIXES: readonly string[] = [
  'utm_',
  'ref_',
  'aff_',
  'sc_',
  'mc_',
  'pf_rd_',
  'pd_rd_',
];

export function isSafeOutboundUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isBlockedIpv4(octets: number[]): boolean {
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a >= 224) return true; // multicast & reserved (224.0.0.0/4, 240.0.0.0/4)
  return false;
}

function parseMappedIpv4(host: string): number[] | null {
  const lower = host.toLowerCase();
  if (!lower.startsWith('::ffff:')) return null;
  const suffix = lower.slice('::ffff:'.length);
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(suffix)) {
    return suffix.split('.').map(Number);
  }
  const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(suffix);
  if (hexMatch) {
    const hi = parseInt(hexMatch[1], 16);
    const lo = parseInt(hexMatch[2], 16);
    return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
  }
  return null;
}

export function isPrivateOrLoopbackHost(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return true;
  }

  if (parsed.username || parsed.password) {
    return true;
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host === '0:0:0:0:0:0:0:0'
  ) {
    return true;
  }

  if (host.includes(':')) {
    const mapped = parseMappedIpv4(host);
    if (mapped) return isBlockedIpv4(mapped);
    if (/^(fc|fd)[0-9a-f]{2}:/.test(host)) return true; // IPv6 ULA
    if (/^fe[89ab][0-9a-f]:/.test(host)) return true; // IPv6 link-local
    return false;
  }

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return isBlockedIpv4(host.split('.').map(Number));
  }

  return false;
}

export function isAllowedFeedUrl(raw: string): { ok: boolean; reason?: string } {
  const trimmed = raw.trim();
  if (!isSafeOutboundUrl(trimmed)) {
    return { ok: false, reason: 'Feed URL must use http: or https: protocol' };
  }
  if (isPrivateOrLoopbackHost(trimmed)) {
    return { ok: false, reason: 'Private, loopback, or local network feed URLs are blocked' };
  }
  return { ok: true };
}

export function extractHostname(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  if (TRACKING_PARAM_EXACT.has(lower)) return true;
  return TRACKING_PARAM_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function normalizeDealUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!isSafeOutboundUrl(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
  parsed.protocol = protocol;
  parsed.hostname = hostname;
  parsed.hash = '';

  if (/(^|\.)amazon\./i.test(hostname)) {
    parsed.pathname = parsed.pathname.replace(/\/ref=[^/]*\/?$/i, '');
  }

  if (parsed.pathname.length > 1) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  }

  const kept: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    if (!isTrackingParam(key)) {
      kept.push([key, value]);
    }
  });
  kept.sort(([ka, va], [kb, vb]) => {
    const keyCmp = ka.localeCompare(kb);
    return keyCmp !== 0 ? keyCmp : va.localeCompare(vb);
  });

  const nextParams = new URLSearchParams();
  for (const [k, v] of kept) {
    nextParams.append(k, v);
  }

  const port = parsed.port ? `:${parsed.port}` : '';
  const query = nextParams.toString();
  const pathname = parsed.pathname === '/' ? '' : parsed.pathname;

  return `${protocol}//${hostname}${port}${pathname}${query ? `?${query}` : ''}`;
}
