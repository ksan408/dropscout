import type { TrackedTrial } from './types.js';

export function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function toIcsDate(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) {
    const fallback = new Date();
    return `${fallback.getUTCFullYear()}${String(fallback.getUTCMonth() + 1).padStart(2, '0')}${String(fallback.getUTCDate()).padStart(2, '0')}`;
  }
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

function nextIcsDate(iso: string): string {
  const d = new Date(iso);
  const base = Number.isFinite(d.getTime()) ? d.getTime() : Date.now();
  return toIcsDate(new Date(base + 86_400_000).toISOString());
}

function toIcsStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildTrialIcs(trial: TrackedTrial, now = new Date()): string {
  const startDate = toIcsDate(trial.cancelByAt);
  const endDate = nextIcsDate(trial.cancelByAt);
  const costLine =
    trial.renewalCost !== null ? `Renewal: $${trial.renewalCost.toFixed(2)}` : 'Renewal: check account';
  const descParts = [
    `Merchant: ${trial.merchant}`,
    `Type: ${trial.kind}`,
    costLine,
    trial.notes ? `Notes: ${trial.notes}` : '',
    'Tracked locally with DropScout.',
  ].filter(Boolean);

  const summary = `Cancel ${trial.merchant}: ${trial.title}`;
  const uid = `${trial.id.replace(/[^a-zA-Z0-9._-]/g, '-')}@dropscout.local`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DropScout//Trial Tracker//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${toIcsStamp(now)}`,
    `DTSTART;VALUE=DATE:${startDate}`,
    `DTEND;VALUE=DATE:${endDate}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
    'STATUS:CONFIRMED',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-P2D',
    `DESCRIPTION:${escapeIcsText(`2 days left to cancel ${trial.merchant} (${trial.title})`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}

export function downloadTrialIcs(trial: TrackedTrial): void {
  const content = buildTrialIcs(trial);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeName = trial.merchant.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trial';
  const link = document.createElement('a');
  link.href = url;
  link.download = `dropscout-cancel-${safeName}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
