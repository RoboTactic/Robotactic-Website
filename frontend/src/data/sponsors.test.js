import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORY_KEYS, groupSponsors, sortSponsors, sponsorDescription, sponsorMark, sponsorName, validateSponsorForm } from './sponsors.js';

const record = (id, category, extra = {}) => ({ id, category, name_ar: `راعٍ ${id}`, name_en: `Sponsor ${id}`, display_order: id, ...extra });

test('the eight categories match the database constraint, in page order', () => {
  assert.deepEqual(CATEGORY_KEYS, ['strategic_partner', 'main_sponsor', 'platinum_sponsor', 'gold_sponsor', 'silver_sponsor', 'bronze_sponsor', 'community_partner', 'supporting_entity']);
});

test('only sections and tiers with records are shown, in page order', () => {
  const sections = groupSponsors([record(3, 'gold_sponsor'), record(1, 'community_partner'), record(2, 'platinum_sponsor'), record(9, 'unknown')]);
  assert.deepEqual(sections.map((section) => section.id), ['tiers', 'community']);
  assert.deepEqual(sections[0].groups.map((group) => group.category.key), ['platinum_sponsor', 'gold_sponsor']);
  assert.deepEqual(groupSponsors([]), []);
  assert.deepEqual(groupSponsors(null), []);
});

test('featured records come first, then display order, then id', () => {
  const sorted = sortSponsors([record(1, 'main_sponsor', { display_order: 2 }), record(2, 'main_sponsor', { display_order: 1 }),
    record(3, 'main_sponsor', { display_order: 9, is_featured: true }), record(4, 'main_sponsor', { display_order: null })]);
  assert.deepEqual(sorted.map((item) => item.id), [3, 2, 1, 4]);
});

test('names follow the page language with a fallback, and marks are stable', () => {
  assert.equal(sponsorName({ name_ar: 'أ', name_en: 'A' }, 'en'), 'A');
  assert.equal(sponsorName({ name_ar: 'أ', name_en: '' }, 'en'), 'أ');
  assert.deepEqual(sponsorMark({ id: 7, name_en: 'Circuit Atlas (Demo)' }), { initials: 'CA', glyph: 1 });
  assert.deepEqual(sponsorMark({ id: 7, name_en: 'Circuit Atlas (Demo)' }), sponsorMark({ id: 7, name_en: 'Circuit Atlas (Demo)' }));
  assert.equal(sponsorMark({ id: 2, name_en: 'Orbit' }).initials, 'OR');
});

test('demo records show no description on a card; real records show theirs in the page language', () => {
  const texts = { description_ar: 'وصف', description_en: 'About' };
  assert.equal(sponsorDescription(record(1, 'gold_sponsor', { ...texts, is_demo: true }), 'ar'), '');
  assert.equal(sponsorDescription(record(1, 'gold_sponsor', { ...texts, is_demo: true }), 'en'), '');
  assert.equal(sponsorDescription(record(2, 'gold_sponsor', { ...texts, is_demo: false }), 'ar'), 'وصف');
  assert.equal(sponsorDescription(record(2, 'gold_sponsor', texts), 'en'), 'About');
  assert.equal(sponsorDescription(record(3, 'gold_sponsor', { description_ar: 'وصف' }), 'en'), 'وصف'); // falls back to the other language
  assert.equal(sponsorDescription(null, 'ar'), '');
});

test('form checks match the server rules', () => {
  const valid = { name_ar: 'اسم', name_en: 'Name', category: 'main_sponsor', website_url: 'https://example.com', logo_url: 'https://cdn.example.com/logo.png', display_order: '3' };
  assert.deepEqual(validateSponsorForm(valid), {});
  const errors = validateSponsorForm({ name_ar: ' ', name_en: '', category: 'diamond', website_url: 'javascript:alert(1)', logo_url: 'http://cdn.example.com/x.png', display_order: '0', description_en: 'x'.repeat(1001) });
  assert.deepEqual(Object.keys(errors).sort(), ['category', 'description_en', 'display_order', 'logo_url', 'name_ar', 'name_en', 'website_url']);
});
