// Property type on the public pages — localized, never a raw key.
//
// Regression for "the unit/property type is not showing on the listing":
//   - the listing detail page never showed the property type at all;
//   - home-page cards and similar listings never showed it;
//   - /listings cards and the map preview showed a capitalised raw key
//     ("Apartment", "Row_rooms") in English on Lao and Chinese pages.
// Every surface now resolves the label through getPropertyTypeLabel()
// (terminology.js PROPERTY_TYPES) and omits it for empty/unknown values.
//
// Drives the real pages with the real components.js renderer; Supabase REST is
// intercepted with fixtures, nothing touches a live project.
const { test, expect } = require('@playwright/test');

const LABELS = {
  house:      { en: 'House',      lo: 'ເຮືອນ',     zh: '独栋别墅' },
  townhouse:  { en: 'Townhouse',  lo: 'ທາວເຮົາສ໌', zh: '联排别墅' },
  villa:      { en: 'Villa',      lo: 'ວິນລ່າ',     zh: '别墅' },
  row_rooms:  { en: 'Row Rooms',  lo: 'ຫ້ອງແຖວ',    zh: '出租房' },
  apartment:  { en: 'Apartment',  lo: 'ອາພາດເມັນ', zh: '公寓' },
  condo:      { en: 'Condo',      lo: 'ຄອນໂດ',     zh: '公寓楼' },
  commercial: { en: 'Commercial', lo: 'ອາຄານພານິດ', zh: '商业地产' },
  land:       { en: 'Land',       lo: 'ທີ່ດິນ',     zh: '土地' },
};
const TYPES = Object.keys(LABELS);
const LANGS = ['lo', 'en', 'zh'];
// The card's own transaction text comes from components.js transactionLabel();
// read it from the page rather than duplicating that table here.
const rentLabel = (page, lang) => page.evaluate(l => transactionLabel('for_rent', l), lang);

// Raw keys / capitalised guesses that must never reach the screen.
const FORBIDDEN = /\b(row_rooms|Row_rooms|house|townhouse|villa|apartment|condo|commercial|land|duplex|Duplex)\b/;

function property(o) {
  return Object.assign({
    id: 'id-' + o.slug, slug: o.slug, status: 'active', workflow_status: 'active', market_status: 'available',
    transaction_type: 'for_rent', property_type: 'apartment',
    title_en: 'T ' + o.slug, title_lo: 'T ' + o.slug, title_zh: 'T ' + o.slug,
    district_en: 'Sisattanak', district_lo: 'ສີສັດຕະນາກ', district_zh: '西沙达纳',
    village_en: 'Thongkang', images: [], features: [], amenities: [], highlights: [],
    bedrooms: 1, bathrooms: 1, sqm: 40, created_at: '2026-08-01T00:00:00Z',
    price_amount: 450, price_currency: 'USD', price_frequency: 'monthly', price_display: '$450 / month',
    contacts: null, parties: null, property_contacts: [], unit_types: []
  }, o);
}

// One card per registered type, plus the three values that must show nothing.
const FIXTURES = TYPES.map(t => property({ slug: 'type-' + t, property_type: t }))
  .concat([
    property({ slug: 'type-empty',   property_type: '' }),
    property({ slug: 'type-null',    property_type: null }),
    property({ slug: 'type-unknown', property_type: 'duplex' }),
  ]);
const NO_TYPE = ['type-empty', 'type-null', 'type-unknown'];

async function stubNetwork(page, handlers) {
  await page.route('**cdn.jsdelivr.net/**', r => r.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('**unpkg.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('**/functions/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route(u => /\/rest\/v1\/properties\?/.test(u.toString()), (r, req) => {
    const body = handlers(req.url());
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

const cardFor = (page, slug) => page.locator(`a.pt-card[href*="slug=${slug}&"], a.pt-card[href$="slug=${slug}"]`);
const previewFor = (page, slug) => page.locator(`a.pt-preview[href*="slug=${slug}&"], a.pt-preview[href$="slug=${slug}"]`);

for (const lang of LANGS) {
  test.describe(`lang=${lang}`, () => {

    test('/listings cards: "<transaction> · <localized type>", nothing for empty/unknown', async ({ page }) => {
      await stubNetwork(page, () => FIXTURES);
      await page.goto('/listings.html?lang=' + lang);
      await page.waitForSelector('.pt-card', { timeout: 15000 });
      const rent = await rentLabel(page, lang);
      for (const t of TYPES) {
        const tag = cardFor(page, 'type-' + t).locator('.pt-card-tag');
        await expect(tag).toHaveText(`${rent} · ${LABELS[t][lang]}`);
      }
      for (const slug of NO_TYPE) {
        // Transaction only -- no trailing separator, no raw key.
        await expect(cardFor(page, slug).locator('.pt-card-tag')).toHaveText(rent);
      }
      const allTags = await page.locator('.pt-card-tag').allTextContents();
      for (const txt of allTags) expect(txt).not.toMatch(FORBIDDEN);
    });

    test('/listings map preview: localized type in the specs line, omitted for empty/unknown', async ({ page }) => {
      await stubNetwork(page, () => FIXTURES);
      await page.goto('/listings.html?lang=' + lang);
      await page.waitForSelector('.pt-card', { timeout: 15000 });
      for (const p of FIXTURES) {
        const specs = await page.evaluate((prop) => {
          showMapPreview(prop);   // the page's own map-pin preview renderer
          return document.getElementById('mp-specs').textContent;
        }, p);
        if (NO_TYPE.includes(p.slug)) {
          expect(specs).not.toMatch(FORBIDDEN);
          for (const t of TYPES) expect(specs).not.toContain(LABELS[t][lang]);
        } else {
          expect(specs.endsWith(' · ' + LABELS[p.property_type][lang])).toBe(true);
          expect(specs).not.toMatch(FORBIDDEN);
        }
      }
    });

    // index.html shows the first 4 cards (slice(0, 4)), so the 11 fixtures
    // are checked in batches that fit on the page.
    const HOME_BATCHES = [TYPES.slice(0, 4), TYPES.slice(4, 8), []];
    HOME_BATCHES.forEach((batch, i) => {
      const rows = batch.length ? FIXTURES.filter(p => batch.includes(p.property_type))
                                : FIXTURES.filter(p => NO_TYPE.includes(p.slug));
      test(`home page cards (batch ${i + 1}): localized type line, transaction stays on the image pill`, async ({ page }) => {
        await stubNetwork(page, () => rows);
        await page.goto('/index.html?lang=' + lang);
        await page.waitForSelector('.pt-card', { timeout: 15000 });
        for (const t of batch) {
          await expect(cardFor(page, 'type-' + t).locator('.pt-card-tag')).toHaveText(LABELS[t][lang]);
        }
        if (!batch.length) {
          for (const slug of NO_TYPE) {
            await expect(cardFor(page, slug)).toHaveCount(1);
            await expect(cardFor(page, slug).locator('.pt-card-tag')).toHaveCount(0);
          }
        }
        const allTags = await page.locator('.pt-card-tag').allTextContents();
        for (const txt of allTags) expect(txt).not.toMatch(FORBIDDEN);
      });
    });

    // The similar grid shows at most 8 cards, so the typed rows and the
    // empty/unknown rows are served on two separate detail-page visits.
    function similarStub(similarRows) {
      let served = false;
      return (url) => {
        if (/slug=eq\./.test(url)) {
          const slug = decodeURIComponent(url.match(/slug=eq\.([^&]+)/)[1]);
          return FIXTURES.filter(p => p.slug === slug);
        }
        if (/property_type=eq\./.test(url)) {
          // Serve the similar set once; later fallback tiers get nothing (the
          // stub can't apply the id=not.in exclusion).
          if (served) return [];
          served = true;
          return similarRows;
        }
        return [];
      };
    }

    test('listing detail: localized type badge next to the transaction badge; similar listings show all 8 types', async ({ page }) => {
      // Detail page for a row_rooms listing; similar = one listing of every type.
      await stubNetwork(page, similarStub(FIXTURES.filter(p => TYPES.includes(p.property_type))));
      await page.goto('/listing.html?slug=type-row_rooms&lang=' + lang);
      const row = page.locator('.hero-badges-row');
      await expect(row.locator('.tx-badge').first()).toBeVisible({ timeout: 15000 });
      await expect(row.locator('.property-type-badge')).toHaveText(LABELS.row_rooms[lang]);
      expect(await row.textContent()).not.toMatch(FORBIDDEN);

      const grid = page.locator('#similar-grid');
      await grid.scrollIntoViewIfNeeded();
      await expect(grid.locator('a.pt-preview').first()).toBeVisible({ timeout: 15000 });
      for (const t of TYPES) {
        await expect(previewFor(page, 'type-' + t).locator('.pt-preview-loc')).toContainText(' · ' + LABELS[t][lang]);
      }
    });

    test('similar listings: empty/null/unknown types show the district only', async ({ page }) => {
      await stubNetwork(page, similarStub(FIXTURES.filter(p => NO_TYPE.includes(p.slug))));
      await page.goto('/listing.html?slug=type-apartment&lang=' + lang);
      const grid = page.locator('#similar-grid');
      await expect(page.locator('.hero-badges-row .tx-badge').first()).toBeVisible({ timeout: 15000 });
      await grid.scrollIntoViewIfNeeded();
      await expect(grid.locator('a.pt-preview').first()).toBeVisible({ timeout: 15000 });
      for (const slug of NO_TYPE) {
        const loc = previewFor(page, slug).locator('.pt-preview-loc');
        await expect(loc).toHaveCount(1);
        const txt = (await loc.textContent()).trim();
        expect(txt).not.toContain(' · ');
        expect(txt).not.toMatch(FORBIDDEN);
      }
    });

    for (const slug of NO_TYPE) {
      test(`listing detail: no type badge for ${slug}`, async ({ page }) => {
        await stubNetwork(page, (url) => /slug=eq\./.test(url) ? FIXTURES.filter(p => p.slug === slug) : []);
        await page.goto(`/listing.html?slug=${slug}&lang=${lang}`);
        const row = page.locator('.hero-badges-row');
        await expect(row.locator('.tx-badge').first()).toBeVisible({ timeout: 15000 });
        await expect(row.locator('.property-type-badge')).toHaveCount(0);
        expect(await row.textContent()).not.toMatch(FORBIDDEN);
      });
    }
  });
}
