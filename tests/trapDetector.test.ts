import { describe, expect, it } from 'vitest';
import { detectTraps } from '../server/engine/trapDetector.js';

describe('trapDetector', () => {
  it('flags phone carrier traps and marks hasHardTrap true', () => {
    const res = detectTraps(
      'FREE Flagship Phone w/ new line port-in and eligible trade-in over 36 monthly bill credits',
      'FREEBIE',
    );
    expect(res.trapFlags).toContain('NEW_LINE_PORTIN');
    expect(res.trapFlags).toContain('BILL_CREDITS');
    expect(res.trapFlags).toContain('TRADE_IN');
    expect(res.hasHardTrap).toBe(true);
    expect(res.isExpired).toBe(false);
  });

  it('auto-flags AUTO_RENEWS for TRIAL unless explicitly no card required / auto-cancel', () => {
    const withAuto = detectTraps('Paramount+ 30-day free trial membership', 'TRIAL');
    expect(withAuto.trapFlags).toContain('AUTO_RENEWS');
    expect(withAuto.hasHardTrap).toBe(false);

    const noCard = detectTraps('Coursera 7-day free trial — no credit card required', 'TRIAL');
    expect(noCard.trapFlags).not.toContain('AUTO_RENEWS');

    const autoCancel = detectTraps('Streaming 14-day free trial, auto-cancel included', 'TRIAL');
    expect(autoCancel.trapFlags).not.toContain('AUTO_RENEWS');
  });

  it('flags YMMV, IN_STORE_ONLY, MEMBERSHIP_REQUIRED, and REBATE', () => {
    const res = detectTraps(
      'Select accounts YMMV: In-store only Prime only deal after $20 mail-in rebate',
      'COUPON',
    );
    expect(res.trapFlags).toContain('YMMV');
    expect(res.trapFlags).toContain('IN_STORE_ONLY');
    expect(res.trapFlags).toContain('MEMBERSHIP_REQUIRED');
    expect(res.trapFlags).toContain('REBATE');
  });

  it('flags EXPIRED cleanly without false-positiving on Red Dead Redemption', () => {
    expect(detectTraps('[EXPIRED] Keyboard 85% off OOS', 'COUPON').isExpired).toBe(true);
    expect(detectTraps('[EXPIRED] Keyboard 85% off', 'COUPON').hasHardTrap).toBe(true);
    expect(detectTraps('Out of stock at Best Buy', 'COUPON').isExpired).toBe(true);
    expect(detectTraps('Red Dead Redemption 2 PC $14.99', 'COUPON').trapFlags).not.toContain('EXPIRED');
  });
});
