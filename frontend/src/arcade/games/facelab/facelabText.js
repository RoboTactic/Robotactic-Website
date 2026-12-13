import { plural } from '../../services/plural.js';

/* Face Lab wording that depends on numbers (plain data, testable). */
export { plural };

export const CHECKS = Object.freeze({
  ar: { zero: '{n} فحص', one: 'فحص واحد', two: 'فحصان', few: '{n} فحوص', many: '{n} فحصًا', other: '{n} فحص' },
  en: { one: '{n} check', other: '{n} checks' },
});

/* After a preposition ("in 2 checks" → «في فحصين») Arabic needs the genitive dual. */
export const CHECKS_AFTER_PREPOSITION = Object.freeze({ ar: { ...CHECKS.ar, two: 'فحصين' }, en: CHECKS.en });

export const PARTS_COUNT = Object.freeze({
  ar: { zero: '{n} أجزاء', one: 'جزء واحد', two: 'جزآن', few: '{n} أجزاء', many: '{n} جزءًا', other: '{n} جزء' },
  en: { one: '{n} part', other: '{n} parts' },
});
