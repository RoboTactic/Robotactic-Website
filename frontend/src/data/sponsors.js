/*
  Sponsors & Success Partners: categories, page groups and small pure helpers shared by the public
  page (/sponsors) and the dashboard. Records come from GET /api/public/sponsors (published only)
  and /api/admin/sponsors (Super Admin). Labels are [Arabic, English] pairs.
*/

// The page's introduction: its hero uses it, and so does its section on the Home page.
export const SPONSORS_INTRO = Object.freeze({
  overline: 'OUR ECOSYSTEM',
  title: ['الرعاة وشركاء النجاح', 'Sponsors & Success Partners'],
  lead: [
    'منظومة من الجهات التي تؤمن بأن الابتكار يقوده التفكير؛ تدعم المسابقات والورش وتمنح المواهب الشابة مساحة للتجربة والمنافسة العادلة.',
    'An ecosystem of organizations that believe innovation is driven by thinking: they support the competitions and workshops, and give young talent room to experiment and compete fairly.',
  ],
  explore: ['استكشف المنظومة', 'Explore the ecosystem'],
});

// The eight categories, in page order (same values as the database check constraint).
export const SPONSOR_CATEGORIES = Object.freeze([
  { key: 'strategic_partner', label: ['شريك استراتيجي', 'Strategic Partner'], plural: ['الشركاء الاستراتيجيون', 'Strategic Partners'] },
  { key: 'main_sponsor', label: ['راعٍ رئيسي', 'Main Sponsor'], plural: ['الرعاة الرئيسيون', 'Main Sponsors'] },
  { key: 'platinum_sponsor', label: ['راعٍ بلاتيني', 'Platinum Sponsor'], plural: ['الرعاة البلاتينيون', 'Platinum Sponsors'], tier: 'platinum' },
  { key: 'gold_sponsor', label: ['راعٍ ذهبي', 'Gold Sponsor'], plural: ['الرعاة الذهبيون', 'Gold Sponsors'], tier: 'gold' },
  { key: 'silver_sponsor', label: ['راعٍ فضي', 'Silver Sponsor'], plural: ['الرعاة الفضيون', 'Silver Sponsors'], tier: 'silver' },
  { key: 'bronze_sponsor', label: ['راعٍ برونزي', 'Bronze Sponsor'], plural: ['الرعاة البرونزيون', 'Bronze Sponsors'], tier: 'bronze' },
  { key: 'community_partner', label: ['شريك مجتمعي', 'Community Partner'], plural: ['شركاء المجتمع', 'Community Partners'] },
  { key: 'supporting_entity', label: ['جهة داعمة', 'Supporting Entity'], plural: ['الجهات الداعمة', 'Supporting Entities'] },
]);
export const CATEGORY_KEYS = Object.freeze(SPONSOR_CATEGORIES.map((item) => item.key));
export const categoryOf = (key) => SPONSOR_CATEGORIES.find((item) => item.key === key) || null;

// Public page sections. Card size steps down with prominence; tiers share one section.
export const SPONSOR_SECTIONS = Object.freeze([
  { id: 'strategic', categories: ['strategic_partner'], size: 'xl', overline: 'STRATEGIC',
    title: ['الشركاء الاستراتيجيون', 'Strategic Partners'],
    intro: ['جهات تشاركنا الرؤية وتصنع معنا أثر RoboTactic على المدى البعيد.', 'Organizations that share our vision and shape the long-term impact of RoboTactic with us.'] },
  { id: 'main', categories: ['main_sponsor'], size: 'lg', overline: 'MAIN SPONSORS',
    title: ['الرعاة الرئيسيون', 'Main Sponsors'],
    intro: ['الداعمون الأساسيون الذين يجعلون التحدي ممكنًا.', 'The core supporters who make the challenge possible.'] },
  { id: 'tiers', categories: ['platinum_sponsor', 'gold_sponsor', 'silver_sponsor', 'bronze_sponsor'], overline: 'SPONSORSHIP TIERS',
    title: ['مستويات الرعاية', 'Sponsorship Tiers'],
    intro: ['رعاة يدعمون المسابقات والورش وتجربة المشاركين بمستويات مختلفة.', 'Sponsors supporting competitions, workshops and the participant experience at every level.'] },
  { id: 'community', categories: ['community_partner'], size: 'md', overline: 'COMMUNITY',
    title: ['شركاء المجتمع', 'Community Partners'],
    intro: ['مجتمعات تقنية وتعليمية تقرّب الروبوتات من الجميع.', 'Tech and learning communities that bring robotics closer to everyone.'] },
  { id: 'supporting', categories: ['supporting_entity'], size: 'sm', overline: 'SUPPORT',
    title: ['الجهات الداعمة', 'Supporting Entities'],
    intro: ['جهات تسهم في تنظيم الحدث ونجاحه.', 'Entities that help organize the event and make it succeed.'] },
]);
export const TIER_SIZE = Object.freeze({ platinum_sponsor: 'lg', gold_sponsor: 'md', silver_sponsor: 'sm', bronze_sponsor: 'xs' });

// Within a category: featured first, then display order, then id (stable).
export function sortSponsors(records) {
  return [...records].sort((a, b) => Number(Boolean(b.is_featured)) - Number(Boolean(a.is_featured))
    || (a.display_order ?? Number.MAX_SAFE_INTEGER) - (b.display_order ?? Number.MAX_SAFE_INTEGER)
    || a.id - b.id);
}

// Published records grouped for the page; sections and tiers without records are left out.
export function groupSponsors(records) {
  const list = Array.isArray(records) ? records.filter((record) => CATEGORY_KEYS.includes(record?.category)) : [];
  return SPONSOR_SECTIONS.map((section) => ({
    ...section,
    groups: section.categories
      .map((key) => ({ category: categoryOf(key), records: sortSponsors(list.filter((record) => record.category === key)) }))
      .filter((group) => group.records.length > 0),
  })).filter((section) => section.groups.length > 0);
}

// Name in the page language, falling back to the other language.
export const sponsorName = (record, language) => (language === 'en' ? record?.name_en || record?.name_ar : record?.name_ar || record?.name_en) || '';
export const sponsorText = (record, key, language) => (language === 'en' ? record?.[`${key}_en`] || record?.[`${key}_ar`] : record?.[`${key}_ar`] || record?.[`${key}_en`]) || '';
// Description shown on a public card. Demo records are sample entries: the page announces them once
// (its "Demo content" notice), so their cards show the name, category and tier only. The record
// itself keeps its description; unticking "demo" in the dashboard shows it again.
export const sponsorDescription = (record, language) => (record?.is_demo ? '' : sponsorText(record, 'description', language));

// Original placeholder mark for records without a logo: up to two initials (Latin from the
// English name, so the mark reads the same in both languages) and one of six geometric glyphs,
// chosen from the record id so a record always keeps the same mark.
export function sponsorMark(record) {
  const words = String(record?.name_en || record?.name_ar || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toLocaleUpperCase('en');
  const id = Number.isInteger(record?.id) ? record.id : [...initials].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return { initials, glyph: ((id % 6) + 6) % 6 };
}

// Form checks shared with the server rules (adminContentService): required names and category,
// lengths, http(s) website and HTTPS logo. Returns { field: [ar, en] } for the fields in error.
export const SPONSOR_LIMITS = Object.freeze({ name_ar: 200, name_en: 200, description_ar: 1000, description_en: 1000, sponsorship_tier_ar: 80, sponsorship_tier_en: 80 });
export function validateSponsorForm(values) {
  const errors = {};
  for (const key of ['name_ar', 'name_en']) if (!String(values[key] || '').trim()) errors[key] = ['هذا الحقل مطلوب.', 'This field is required.'];
  if (!CATEGORY_KEYS.includes(values.category)) errors.category = ['اختر الفئة.', 'Choose a category.'];
  for (const [key, max] of Object.entries(SPONSOR_LIMITS)) {
    if (!errors[key] && String(values[key] || '').trim().length > max) errors[key] = [`الحد الأقصى ${max} حرفًا.`, `Use ${max} characters or fewer.`];
  }
  const url = (value, https) => {
    try { const parsed = new URL(value); return https ? parsed.protocol === 'https:' : ['http:', 'https:'].includes(parsed.protocol); } catch { return false; }
  };
  if (values.website_url && !url(values.website_url, false)) errors.website_url = ['أدخل رابطًا يبدأ بـ https:// أو http://', 'Enter a link that starts with https:// or http://'];
  if (values.logo_url && !url(values.logo_url, true)) errors.logo_url = ['رابط الشعار يجب أن يبدأ بـ https://', 'The logo link must start with https://'];
  if (values.display_order !== '' && values.display_order != null && (!/^\d+$/.test(String(values.display_order)) || Number(values.display_order) < 1 || Number(values.display_order) > 100000)) {
    errors.display_order = ['أدخل رقمًا من 1 إلى 100000.', 'Enter a number from 1 to 100000.'];
  }
  return errors;
}
