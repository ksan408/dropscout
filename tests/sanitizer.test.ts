import { describe, expect, it } from 'vitest';
import {
  decodeHtmlEntities,
  sanitizeHtmlToText,
  sanitizeTitle,
  sanitizeUrl,
} from '../server/ingest/sanitizer.js';

describe('sanitizer', () => {
  it('strips script, style, iframe, svg, comments, and 1x1 tracking pixels', () => {
    const dirty =
      '<p>Free coffee!</p><!-- hidden --><script>alert("xss")</script>' +
      '<style>body{display:none}</style><iframe src="https://evil.test"></iframe>' +
      '<svg onload="alert(1)"><circle/></svg>' +
      '<img src="https://track.test/px.gif" width="1" height="1" onerror="alert(1)" />' +
      '<div>Claim today.</div>';
    expect(sanitizeHtmlToText(dirty)).toBe('Free coffee! Claim today.');
  });

  it('cleans RSS entity-encoded HTML tags safely', () => {
    const encoded = '&lt;p&gt;Save &amp; stack&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt; Great deal!';
    expect(sanitizeHtmlToText(encoded)).toBe('Save & stack Great deal!');
  });

  it('does not double-decode &amp;lt;script&amp;gt; into executable tags', () => {
    const doubleEncoded = 'Literal example: &amp;lt;script&amp;gt;test&amp;lt;/script&amp;gt;';
    expect(decodeHtmlEntities(doubleEncoded)).toBe('Literal example: &lt;script&gt;test&lt;/script&gt;');
    expect(sanitizeHtmlToText(doubleEncoded)).toBe('Literal example: &lt;script&gt;test&lt;/script&gt;');
  });

  it('decodes common named and numeric entities while ignoring invalid code points', () => {
    expect(decodeHtmlEntities('Wendy&#39;s &mdash; $0&#x21; &#999999999; &#xD800;')).toBe(
      "Wendy's — $0!  ",
    );
  });

  it('preserves math comparisons and truncates cleanly', () => {
    expect(sanitizeHtmlToText('Orders < 10 get bonus')).toBe('Orders < 10 get bonus');
    const long = sanitizeTitle('A'.repeat(320));
    expect(long.length).toBe(280);
    expect(long.endsWith('…')).toBe(true);
  });

  it('sanitizes outbound URLs strictly to http/https', () => {
    expect(sanitizeUrl('https://example.com/a?x=1&amp;y=2')).toBe('https://example.com/a?x=1&y=2');
    expect(sanitizeUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeUrl('vbscript:msgbox(1)')).toBeNull();
  });
});
