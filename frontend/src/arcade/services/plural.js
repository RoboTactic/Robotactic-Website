/*
  Counted phrases in Arabic and English using the browser's plural rules, so Arabic gets its
  singular, dual, few (3–10) and many (11–99) forms. `{n}` in a form is replaced by the number.
    plural('ar', 2, MOVES) → "حركتان"      plural('en', 1, MOVES) → "1 move"
*/
const rules = { ar: new Intl.PluralRules('ar'), en: new Intl.PluralRules('en') };

export function plural(language, count, forms) {
  const lang = language === 'en' ? 'en' : 'ar';
  const set = forms[lang];
  const form = set[rules[lang].select(count)] ?? set.other;
  return form.replace('{n}', String(count));
}

export const MOVES = Object.freeze({
  ar: { zero: '{n} حركة', one: 'حركة واحدة', two: 'حركتان', few: '{n} حركات', many: '{n} حركة', other: '{n} حركة' },
  en: { one: '{n} move', other: '{n} moves' },
});

export const PAIRS = Object.freeze({
  ar: { zero: '{n} زوج', one: 'زوج واحد', two: 'زوجان', few: '{n} أزواج', many: '{n} زوجًا', other: '{n} زوج' },
  en: { one: '{n} pair', other: '{n} pairs' },
});

export const CARDS = Object.freeze({
  ar: { zero: '{n} بطاقة', one: 'بطاقة واحدة', two: 'بطاقتان', few: '{n} بطاقات', many: '{n} بطاقة', other: '{n} بطاقة' },
  en: { one: '{n} card', other: '{n} cards' },
});

export const SECONDS = Object.freeze({
  ar: { zero: '{n} ثانية', one: 'ثانية واحدة', two: 'ثانيتان', few: '{n} ثوانٍ', many: '{n} ثانية', other: '{n} ثانية' },
  en: { one: '{n} second', other: '{n} seconds' },
});
