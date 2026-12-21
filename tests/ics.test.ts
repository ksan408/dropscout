import { describe, expect, it } from 'vitest';
import { buildTrialIcs, escapeIcsText } from '../src/lib/ics.js';

describe('ics generator', () => {
  it('escapes RFC 5545 reserved characters cleanly', () => {
    expect(escapeIcsText('Save $12, cancel; path\\ok\nline2')).toBe(
      'Save $12\\, cancel\\; path\\\\ok\\nline2',
    );
  });

  it('builds valid CRLF RFC 5545 VCALENDAR with all-day VEVENT and 2-day-prior VALARM', () => {
    const ics = buildTrialIcs(
      {
        id: 'trial-1',
        dealId: 'deal-1',
        title: 'Paramount+ 30-Day Free Trial, Showtime',
        merchant: 'Paramount+',
        kind: 'TRIAL',
        startedAt: '2026-12-01T12:00:00.000Z',
        cancelByAt: '2026-12-31T12:00:00.000Z',
        renewalCost: 12.99,
        notes: 'Cancel in Settings; avoid $12.99',
        status: 'ACTIVE',
      },
      new Date('2026-12-20T18:00:00.000Z'),
    );

    expect(ics.includes('\r\n')).toBe(true);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('VERSION:2.0');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
    expect(ics).toContain('DTEND;VALUE=DATE:20270101');
    expect(ics).toContain('SUMMARY:Cancel Paramount+: Paramount+ 30-Day Free Trial\\, Showtime');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('ACTION:DISPLAY');
    expect(ics).toContain('TRIGGER:-P2D');
    expect(ics).toContain('END:VALARM');
    expect(ics).toContain('END:VEVENT');
    expect(ics).toContain('END:VCALENDAR');
  });
});
