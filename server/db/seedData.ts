import type { DealUpsertInput, TrackedTrial, WatchRule } from '../../shared/types.js';
export { STARTER_FEEDS } from '../ingest/defaultFeeds.js';

export const STARTER_WATCH_RULES: WatchRule[] = [
  { id: 'watch-steam', keyword: 'Steam', mode: 'BOOST', notify: true, minScore: 7.0 },
  { id: 'watch-chipotle', keyword: 'Chipotle', mode: 'BOOST', notify: true, minScore: 7.5 },
  { id: 'watch-airline', keyword: 'credit card offer', mode: 'HARD_MUTE', notify: false, minScore: 0 },
  { id: 'watch-timeshare', keyword: 'timeshare', mode: 'HARD_MUTE', notify: false, minScore: 0 },
];

function minsAgo(now: number, mins: number): string {
  return new Date(now - mins * 60_000).toISOString();
}

function daysFromNow(now: number, days: number): string {
  return new Date(now + days * 86_400_000).toISOString();
}

export function buildSeedTrials(now = Date.now()): TrackedTrial[] {
  return [
    {
      id: 'trial-paramount-plus',
      dealId: 'deal-trial-paramount',
      title: 'Paramount+ with Showtime — 30-Day Free Trial',
      merchant: 'Paramount+',
      kind: 'TRIAL',
      startedAt: daysFromNow(now, -28),
      cancelByAt: daysFromNow(now, 2),
      renewalCost: 12.99,
      notes: 'Cancel in Account Settings before billing date to avoid $12.99/mo charge.',
      status: 'ACTIVE',
    },
    {
      id: 'trial-kindle-unlimited',
      dealId: 'deal-trial-kindle',
      title: 'Kindle Unlimited — 2 Months Free Promo',
      merchant: 'Amazon',
      kind: 'CREDIT_PROMO',
      startedAt: daysFromNow(now, -42),
      cancelByAt: daysFromNow(now, 18),
      renewalCost: 11.99,
      notes: 'Remember to cancel auto-renew after finishing reading list.',
      status: 'ACTIVE',
    },
  ];
}

type SeedSpec = [
  id: string,
  merchant: string,
  cleanTitle: string,
  lane: DealUpsertInput['lane'],
  subCategory: DealUpsertInput['subCategory'],
  salePrice: number | null,
  origPrice: number | null,
  discountPct: number | null,
  valueLabel: string,
  promoCode: string | null,
  promoConf: DealUpsertInput['promoCodeConfidence'],
  traps: DealUpsertInput['trapFlags'],
  ruleScore: number,
  ageMins: number,
  expiresDays: number | null,
  feeds: Array<[feedId: string, feedName: string, url: string]>,
  summary: string,
  isSaved?: boolean,
];

export function buildSeedDeals(now = Date.now()): DealUpsertInput[] {
  const specs: SeedSpec[] = [
    ['deal-free-epic-game', 'Epic Games Store', 'Frosthaven Digital Edition (PC) — 100% Off This Week', 'FREEBIE', 'DIGITAL', 0, 39.99, 100, '$0.00 (Reg $39.99)', null, 'NONE', [], 9.2, 14, 5, [['feed-gamerpower', 'GamerPower Giveaways', 'https://store.epicgames.com/p/frosthaven'], ['feed-slickdeals-fp', 'Slickdeals Frontpage', 'https://slickdeals.net/f/example-frosthaven'], ['feed-dealnews', 'DealNews', 'https://www.dealnews.com/example-frosthaven']], 'Claim once to keep forever on Epic Games Store. No subscription or card required.', true],
    ['deal-free-steam-indie', 'Steam', 'Steam: Tiny Workshop Simulator Free to Keep (100% Off)', 'FREEBIE', 'DIGITAL', 0, 14.99, 100, '$0.00 (Reg $14.99)', null, 'NONE', [], 8.8, 38, 2, [['feed-gamerpower', 'GamerPower Giveaways', 'https://store.steampowered.com/app/example-workshop'], ['feed-slickdeals-pop', 'Slickdeals Popular', 'https://slickdeals.net/f/example-workshop']], 'Limited-time Steam publisher giveaway. Add to library before the 48-hour window closes.'],
    ['deal-free-wendys-fries', "Wendy's", "Free Any Size Fries w/ App Mobile Offer (No Purchase Req)", 'FREEBIE', 'FOOD', 0, 4.19, 100, '$0.00 (Reg $4.19)', null, 'NONE', ['IN_STORE_ONLY'], 8.1, 52, 1, [['feed-hip2save', 'Hip2Save', 'https://hip2save.com/deals/wendys-free-fries-example'], ['feed-doctor-of-credit', 'Doctor of Credit', 'https://www.doctorofcredit.com/wendys-free-fries-example']], 'Rewards account required inside the Wendy’s mobile app. Valid at participating US locations.'],
    ['deal-free-sample-coffee', 'RoastCraft Coffee', 'Free 2oz Single-Origin Coffee Sample Bag + Free Shipping', 'FREEBIE', 'PHYSICAL', 0, 6.5, 100, '$0.00 Sample', 'TASTE26', 'HIGH', ['YMMV'], 7.9, 95, null, [['feed-dealnews', 'DealNews', 'https://roastcraft.example.com/sample']], 'Apply promo code TASTE26 at checkout to waive both sample and shipping costs. While supplies last.'],
    ['deal-free-ebook-pack', 'O’Reilly Media', 'Free DevOps Field Manual eBook Bundle (DRM-Free PDF/EPUB)', 'FREEBIE', 'DIGITAL', 0, 29.0, 100, '$0.00 (Reg $29.00)', null, 'NONE', [], 7.5, 140, 10, [['feed-doctor-of-credit', 'Doctor of Credit', 'https://oreilly.example.com/devops-free']], 'Direct download after short email form; no credit card required.'],
    ['deal-free-carrier-phone', 'CarrierX Wireless', 'FREE Flagship 256GB Phone w/ New Line Port-In & Trade-In', 'FREEBIE', 'PHYSICAL', 0, 999.0, 100, '$0 w/ 36mo Bill Credits', null, 'NONE', ['NEW_LINE_PORTIN', 'BILL_CREDITS', 'TRADE_IN'], 2.4, 70, 14, [['feed-slickdeals-pop', 'Slickdeals Popular', 'https://carrierx.example.com/promo']], 'Trap example: requires porting in a new line on an unlimited plan plus eligible trade-in; credited over 36 monthly bill credits.'],
    ['deal-bogo-chipotle', 'Chipotle', 'Chipotle: Buy 1 Get 1 Free Entree (Bowls, Burritos, Salads)', 'BOGO', 'FOOD', null, null, 50, 'Buy 1 Get 1 Free', 'BOGO2026', 'HIGH', ['IN_STORE_ONLY'], 8.9, 21, 1, [['feed-hip2save', 'Hip2Save', 'https://hip2save.com/deals/chipotle-bogo-example'], ['feed-slickdeals-fp', 'Slickdeals Frontpage', 'https://slickdeals.net/f/example-chipotle'], ['feed-doctor-of-credit', 'Doctor of Credit', 'https://www.doctorofcredit.com/chipotle-bogo-example']], 'Order two entrees in the app or in-store and apply code BOGO2026. Lower-priced entree is free.', true],
    ['deal-bogo-ultradog', 'PetSupplyCo', 'Buy 1 Get 1 Free Select Dog Treats & Chews (Mix & Match)', 'BOGO', 'RETAIL', null, null, 50, 'B1G1 Mix & Match', null, 'NONE', [], 7.6, 80, 4, [['feed-hip2save', 'Hip2Save', 'https://petsupplyco.example.com/bogo']], 'Discount applies automatically in cart on eligible bags. Free pickup available.'],
    ['deal-bogo-starbucks', 'Starbucks', 'Buy 1 Get 1 50% Off Handcrafted Cold Drinks (2–6 PM)', 'BOGO', 'FOOD', null, null, 25, 'BOGO 50% Off', null, 'NONE', ['IN_STORE_ONLY', 'YMMV'], 6.5, 110, 0.5, [['feed-hip2save', 'Hip2Save', 'https://starbucks.example.com/happy-hour']], 'Check Starbucks Rewards app inbox to confirm account eligibility before heading in.'],
    ['deal-bogo-target-gc', 'Target', 'Buy 2 Household Essentials Get $15 Target GiftCard', 'BOGO', 'CREDIT', null, null, null, 'Free $15 GiftCard', null, 'NONE', ['MEMBERSHIP_REQUIRED'], 8.2, 60, 6, [['feed-slickdeals-fp', 'Slickdeals Frontpage', 'https://target.example.com/household-gc'], ['feed-hip2save', 'Hip2Save', 'https://hip2save.com/deals/target-gc-example']], 'Requires free Target Circle enrollment. Stacks with manufacturer digital coupons on Tide, Bounty, and Charmin.'],
    ['deal-bogo-b2g1-books', 'Barnes & Noble', 'Buy 2 Get 1 Free Select Graphic Novels & Trade Paperbacks', 'BOGO', 'RETAIL', null, null, 33, 'Buy 2 Get 1 Free', 'READ3FOR2', 'MED', [], 7.4, 210, 9, [['feed-slickdeals-pop', 'Slickdeals Popular', 'https://bn.example.com/b2g1']], 'Online and in-store through Sunday. Use code READ3FOR2 if discount does not auto-apply.'],
    ['deal-coupon-anker', 'Amazon', 'Anker 65W GaN 3-Port USB-C Charger $19.99 AC (Reg $49.99)', 'COUPON', 'RETAIL', 19.99, 49.99, 60, '60% Off w/ Code', 'ANKER65W', 'HIGH', [], 8.7, 29, 3, [['feed-slickdeals-fp', 'Slickdeals Frontpage', 'https://amazon.example.com/dp/B0ANKER65'], ['feed-9to5toys', '9to5Toys', 'https://9to5toys.com/example-anker-65w']], 'Clip the $10 on-page coupon AND stack promo code ANKER65W at checkout.'],
    ['deal-coupon-sns-coffee', 'Amazon', 'Lavazza Espresso Beans 2.2lb $9.49 After Coupon + S&S', 'COUPON', 'FOOD', 9.49, 24.99, 62, '$9.49 (62% Off)', null, 'NONE', ['YMMV'], 8.0, 125, null, [['feed-slickdeals-fp', 'Slickdeals Frontpage', 'https://amazon.example.com/dp/B0LAVAZZA']], 'Select Subscribe & Save (can cancel after shipment) and clip the 30% targeted account coupon.'],
    ['deal-coupon-adidas', 'Adidas', 'Extra 40% Off Outlet Shoes & Apparel (Stackable Code)', 'COUPON', 'RETAIL', null, null, 40, 'Extra 40% Off', 'SAVE40X', 'HIGH', [], 7.8, 175, 4, [['feed-dealnews', 'DealNews', 'https://adidas.example.com/outlet'], ['feed-slickdeals-pop', 'Slickdeals Popular', 'https://slickdeals.net/f/example-adidas']], 'Code SAVE40X stacks on already reduced outlet items. Free shipping for adiClub members.'],
    ['deal-coupon-newegg-ssd', 'Newegg', '2TB NVMe Gen4 SSD $89.99 After $20 Mail-In Rebate', 'COUPON', 'GEAR_TECH', 89.99, 149.99, 40, '$89.99 After MIR', 'SSDSAVE20', 'MED', ['REBATE'], 5.8, 240, 7, [['feed-slickdeals-pop', 'Slickdeals Popular', 'https://newegg.example.com/ssd']], 'Price before rebate is $109.99; $20 prepaid card arrives 6–8 weeks after mailing UPC form.'],
    ['deal-coupon-expired', 'Best Buy', 'Mechanical Keyboard 75% Wireless $14.99 AC (Reg $99.99)', 'COUPON', 'GEAR_TECH', 14.99, 99.99, 85, '85% Off [EXPIRED]', 'KEYBD85', 'HIGH', ['EXPIRED'], 3.1, 480, null, [['feed-slickdeals-pop', 'Slickdeals Popular', 'https://bestbuy.example.com/kb']], 'Marked out of stock and expired across retail stores. Kept in seed data to verify Expired trap filter.'],
    ['deal-trial-paramount', 'Paramount+', 'Paramount+ with Showtime — 30-Day Free Trial (New & Returning)', 'TRIAL', 'DIGITAL', 0, 12.99, 100, '30 Days Free', 'SHOWTIME30', 'HIGH', ['AUTO_RENEWS', 'YMMV'], 7.7, 65, 14, [['feed-slickdeals-fp', 'Slickdeals Frontpage', 'https://paramountplus.example.com/trial'], ['feed-hip2save', 'Hip2Save', 'https://hip2save.com/deals/paramount-trial-example']], 'Auto-renews at $12.99/month after 30 days. Track in Trials tab and export a 2-day-before .ics alert.'],
    ['deal-trial-kindle', 'Amazon', 'Kindle Unlimited — 2 Months Free Trial Membership', 'TRIAL', 'DIGITAL', 0, 23.98, 100, '60 Days Free', null, 'NONE', ['AUTO_RENEWS', 'YMMV'], 7.3, 190, 20, [['feed-hip2save', 'Hip2Save', 'https://amazon.example.com/kindle-unlimited-promo']], 'Eligible accounts only. Auto-renews at $11.99/month unless cancelled before renewal date.'],
    ['deal-trial-coursera', 'Google / Coursera', '7-Day Free Trial — No Credit Card Required (Audit Tier)', 'TRIAL', 'DIGITAL', 0, 49.0, 100, '7 Days Free (No Card)', null, 'NONE', [], 7.2, 310, null, [['feed-doctor-of-credit', 'Doctor of Credit', 'https://coursera.example.com/audit']], 'Explicitly states no credit card required to preview full module 1 content, so AUTO_RENEWS is omitted.'],
    ['deal-trial-costco-instacart', 'Instacart', 'Free 90-Day Instacart+ Trial for Costco Members', 'TRIAL', 'FOOD', 0, 29.97, 100, '90 Days Free', null, 'NONE', ['AUTO_RENEWS', 'MEMBERSHIP_REQUIRED'], 6.9, 155, 30, [['feed-slickdeals-pop', 'Slickdeals Popular', 'https://instacart.example.com/costco-trial']], 'Active Costco membership required. Auto-renews at $9.99/mo or annual rate after 90-day trial.'],
  ];

  return specs.map(
    ([
      id, merchant, cleanTitle, lane, subCategory, salePrice, origPrice, discountPct,
      valueLabel, promoCode, promoCodeConfidence, trapFlags, ruleScore, ageMins,
      expiresDays, feeds, sanitizedSummary, isSaved,
    ]) => {
      const firstSeenAt = minsAgo(now, ageMins + (feeds.length - 1) * 9);
      const lastSeenAt = minsAgo(now, ageMins);
      const seenCount = feeds.length;
      const heatScore = Number((ruleScore * 0.8 + seenCount * 1.6 + Math.max(0, 3 - ageMins / 120)).toFixed(2));
      const hasHardTrap = trapFlags.some((f) => f === 'NEW_LINE_PORTIN' || f === 'BILL_CREDITS' || f === 'EXPIRED');
      const isExpired = trapFlags.includes('EXPIRED');
      const isSlickdealsFp = feeds.some(([fid]) => fid === 'feed-slickdeals-fp');
      const communityScore = isSlickdealsFp ? Math.round(ruleScore * 12) : null;
      const primaryUrl = feeds[0][2];
      const aggregatorSource = feeds.find(([, , url]) =>
        /(slickdeals\.net|dealnews\.com|9to5toys\.com|hip2save\.com|doctorofcredit\.com|gun\.deals|moneysavingmom\.com)/i.test(url),
      )?.[2] ?? primaryUrl;
      const isPrimaryAggregator =
        /(slickdeals\.net|dealnews\.com|9to5toys\.com|hip2save\.com|doctorofcredit\.com|gun\.deals|moneysavingmom\.com)/i.test(primaryUrl);
      const directUrl = isPrimaryAggregator ? null : primaryUrl;
      const linkStatus = isPrimaryAggregator ? 'SOURCE_ONLY' : 'DIRECT';
      return {
        id,
        dedupeKey: `seed:${id}`,
        canonicalUrl: primaryUrl,
        directUrl,
        sourceUrl: aggregatorSource,
        linkStatus,
        linkResolvedAt: linkStatus === 'DIRECT' ? lastSeenAt : null,
        merchant,
        cleanTitle,
        rawTitle: cleanTitle,
        sanitizedSummary,
        lane,
        subCategory,
        salePrice,
        origPrice,
        discountPct,
        valueLabel,
        promoCode,
        promoCodeConfidence,
        trapFlags,
        hasHardTrap,
        ruleScore,
        aiScore: null,
        aiSummary: null,
        finalScore: ruleScore,
        communityScore,
        seenCount,
        heatScore,
        firstSeenAt,
        lastSeenAt,
        expiresAt: expiresDays === null ? null : daysFromNow(now, expiresDays),
        isExpired,
        isSaved: Boolean(isSaved),
        isDismissed: false,
        sources: feeds.map(([feedId, feedName, sourceUrl], idx) => ({
          id: `${id}-src-${idx + 1}`,
          feedId,
          feedName,
          sourceUrl,
          sourceTitle: cleanTitle,
          publishedAt: minsAgo(now, ageMins + idx * 9),
        })),
      };
    },
  );
}
