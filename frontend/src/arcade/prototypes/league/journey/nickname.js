/*
  PROTOTYPE · nickname rules for the player-journey design (dev server only). Pure functions.
  [APPROVED — C37] Arabic letters or English letters, plus digits and underscore; 3–16 characters; the two
  scripts are not mixed in one nickname. [APPROVED — L3] One global nickname per player.
  [RECOMMENDATION — §11.3, not approved] Uniqueness on a normalised form (NFKC, lower case; Arabic diacritics
  and tatweel removed, alef forms unified; Arabic-Indic digits read as Western digits) and a reserved list.
  In the real competition the server decides availability; here a sample list stands in for it.
*/
export const NICK_MIN = 3;
export const NICK_MAX = 16;

const ARABIC_LETTER = /[ء-غف-ي]/u;
const LATIN_LETTER = /[A-Za-z]/;
const ALLOWED = /^[ء-غف-يA-Za-z0-9٠-٩_]+$/u;

/* The form two nicknames are compared in: "Nova_7", "nova_٧" and "NOVA_7" are the same nickname. */
export function normaliseNick(value) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '') // tashkeel, superscript alef, tatweel
    .replace(/[آأإٱ]/g, 'ا') // alef forms → bare alef
    .replace(/ى/g, 'ي') // alef maqsura → yeh
    .replace(/ة/g, 'ه') // teh marbuta → heh
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));
}

/*
  Checks a nickname as typed. → { value, checks: { length, characters, oneScript }, status }
  status: 'empty' · 'invalid' (a C37 rule fails) · 'taken' (another player or a reserved name has it) · 'available'
*/
export function checkNick(raw, taken = []) {
  const value = (raw ?? '').trim();
  const length = Array.from(value).length;
  const checks = {
    length: length >= NICK_MIN && length <= NICK_MAX,
    characters: value !== '' && ALLOWED.test(value),
    oneScript: !(ARABIC_LETTER.test(value) && LATIN_LETTER.test(value)),
  };
  if (!value) return { value, checks: { ...checks, oneScript: false }, status: 'empty' };
  if (!checks.length || !checks.characters || !checks.oneScript) return { value, checks, status: 'invalid' };
  const key = normaliseNick(value);
  if (taken.some((name) => normaliseNick(name) === key)) return { value, checks, status: 'taken' };
  return { value, checks, status: 'available' };
}
