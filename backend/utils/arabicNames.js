// Name matching for Arabic (and Latin) names. Used when a list of names typed by a person has to be
// matched to existing member records: differences in diacritics, hamza on alef, alef maqsura,
// tatweel, invisible marks and spacing are ignored. Nothing else is: a name that only resembles a
// record is reported as "near", never accepted silently.
function normalizeName(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[ً-ٰٟـ]/g, "")      // diacritics, superscript alef, tatweel
    .replace(/[أإآٱ]/g, "ا") // alef with hamza, madda or wasla -> alef
    .replace(/ى/g, "ي")                     // alef maqsura -> ya
    .replace(/[​-‏؜﻿]/g, "")      // zero-width and direction marks
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en");
}

/* True when every word of `wanted` appears in `stored`, in the same order, with the same first and
   last word (so «أحمد علي» is near «أحمد محمد علي», but not «علي أحمد» or «أحمد علي حسن»). */
function isOrderedSubset(wanted, stored) {
  const a = wanted.split(" ");
  const b = stored.split(" ");
  if (a.length >= b.length || a[0] !== b[0] || a.at(-1) !== b.at(-1)) return false;
  let index = 0;
  for (const word of b) if (word === a[index]) index += 1;
  return index === a.length;
}

/*
  Match one name against candidate records ({ id, name_ar, name_en, ... }).
  - exact:     one record has the same normalized name (Arabic or English): safe to use.
  - near:      no exact record, but exactly one differs only by spacing or by extra middle names:
               a person must confirm it.
  - ambiguous: more than one record matches: a person must choose.
  - none:      nothing matches.
*/
function matchName(name, candidates) {
  const wanted = normalizeName(name);
  if (!wanted) return { status: "none", matches: [] };
  const names = (record) => [normalizeName(record.name_ar), normalizeName(record.name_en)].filter(Boolean);
  const exact = candidates.filter((record) => names(record).includes(wanted));
  if (exact.length === 1) return { status: "exact", matches: exact };
  if (exact.length > 1) return { status: "ambiguous", matches: exact };
  const squeezed = wanted.replace(/ /g, "");
  const near = candidates.filter((record) => names(record).some((stored) => stored.replace(/ /g, "") === squeezed || isOrderedSubset(wanted, stored)));
  if (near.length === 1) return { status: "near", matches: near };
  if (near.length > 1) return { status: "ambiguous", matches: near };
  return { status: "none", matches: [] };
}

module.exports = { normalizeName, matchName };
