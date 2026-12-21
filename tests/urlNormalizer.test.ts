import { describe, expect, it } from 'vitest';
import {
  extractHostname,
  isAllowedFeedUrl,
  isPrivateOrLoopbackHost,
  isSafeOutboundUrl,
  normalizeDealUrl,
} from '../server/ingest/urlNormalizer.js';

describe('urlNormalizer', () => {
  it('strips tracking query params and sorts remaining params deterministically', () => {
    const raw =
      'HTTPS://www.Example.com/deals/coffee/?utm_source=rss&utm_medium=feed&fbclid=abc&gclid=xyz&ref=home&tag=aff-20&z=2&a=1#section';
    expect(normalizeDealUrl(raw)).toBe('https://example.com/deals/coffee?a=1&z=2');
  });

  it('strips Amazon /ref=... path segments and trailing slashes', () => {
    const raw =
      'https://www.amazon.com/Anker-Charger/dp/B0ANKER65/ref=sr_1_1?tag=dealblog-20&pd_rd_w=123';
    expect(normalizeDealUrl(raw)).toBe('https://amazon.com/Anker-Charger/dp/B0ANKER65');
  });

  it('omits trailing slash on root URL', () => {
    expect(normalizeDealUrl('https://www.example.com/')).toBe('https://example.com');
  });

  it('rejects non-http(s) outbound URLs', () => {
    expect(isSafeOutboundUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeOutboundUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeOutboundUrl('file:///etc/passwd')).toBe(false);
    expect(normalizeDealUrl('ftp://example.com/file')).toBeNull();
  });

  it('extracts lowercase hostname without www.', () => {
    expect(extractHostname('https://WWW.SlickDeals.net/f/123')).toBe('slickdeals.net');
    expect(extractHostname('not a url')).toBeNull();
  });

  it('blocks loopback, private LAN, link-local, metadata, and IPv6 private hosts for feed URLs', () => {
    const blocked = [
      'http://localhost:3001/rss',
      'http://sub.localhost/rss',
      'http://printer.local/feed',
      'http://db.internal/feed',
      'http://127.0.0.1/feed.xml',
      'http://127.0.1.1:8080/feed',
      'http://10.0.0.5/rss',
      'http://172.16.10.2/rss',
      'http://192.168.1.1/rss',
      'http://169.254.169.254/latest/meta-data',
      'http://100.64.0.1/rss',
      'http://0.0.0.0/rss',
      'http://2130706433/rss',
      'http://[::1]/rss',
      'http://[::ffff:127.0.0.1]/rss',
      'http://[fc00::1]/rss',
      'http://[fe80::1]/rss',
    ];
    for (const url of blocked) {
      expect(isPrivateOrLoopbackHost(url), `expected blocked: ${url}`).toBe(true);
      expect(isAllowedFeedUrl(url).ok, `expected disallowed feed URL: ${url}`).toBe(false);
    }
  });

  it('allows valid public http/https RSS feed URLs', () => {
    expect(isAllowedFeedUrl('https://www.reddit.com/r/freebies/.rss').ok).toBe(true);
    expect(isAllowedFeedUrl('https://hip2save.com/feed/').ok).toBe(true);
    expect(isAllowedFeedUrl('https://172.32.0.1/feed.xml').ok).toBe(true);
  });
});
