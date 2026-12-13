/*
  Robo Pairs counted words for plural() (services/plural.js). Classic counts turns (D28): two tiles
  turned over, or one Scan. Arabic keeps the game's existing word «حركة».
*/
export const TURNS = Object.freeze({
  ar: { zero: '{n} حركة', one: 'حركة واحدة', two: 'حركتان', few: '{n} حركات', many: '{n} حركة', other: '{n} حركة' },
  en: { one: '{n} turn', other: '{n} turns' },
});

export const TILES = Object.freeze({
  ar: { zero: '{n} بطاقة', one: 'بطاقة واحدة', two: 'بطاقتان', few: '{n} بطاقات', many: '{n} بطاقة', other: '{n} بطاقة' },
  en: { one: '{n} tile', other: '{n} tiles' },
});
