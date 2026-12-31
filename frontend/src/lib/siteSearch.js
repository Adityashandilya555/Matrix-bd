const NOT_A_LETTER_OR_DIGIT = /[^\p{L}\p{M}\p{N}]+/gu;

// Case, punctuation, spacing and doubled letters don't count, so "ca9001" finds
// CA-9001 and "lakeview" finds Lake View.
const clean = (value) => String(value)
  .toLowerCase()
  .replace(NOT_A_LETTER_OR_DIGIT, '')
  .replace(/([a-z])\1/g, '$1');

// `typed` starts `word` give or take one letter: wrong, extra, missing or swapped.
function oneSlip(typed, word) {
  let i = 0;
  while (i < typed.length && typed[i] === word[i]) i += 1;
  return word.startsWith(typed.slice(i + 1), i + 1)
    || word.startsWith(typed.slice(i + 1), i)
    || word.startsWith(typed.slice(i), i + 1)
    || (typed[i] === word[i + 1] && typed[i + 1] === word[i] && word.startsWith(typed.slice(i + 2), i + 2));
}

// True when every typed word appears somewhere in the fields, in any order.
// Longer words may be one letter off, because people mistype and some saved
// names are misspelt. Anything with a digit must match, or CA-9001 finds CA-9002.
// skipcq: JS-0833
export function matchesSearch(query, fields) {
  const typed = query.trim().split(/\s+/).map(clean).filter(Boolean);
  if (!typed.length) return true;
  const present = fields.filter(Boolean);
  const text = present.map(clean).join(' ');
  return typed.every((t) => text.includes(t) || (
    /^\D{5,}$/.test(t)
    && present.some((f) => String(f).split(NOT_A_LETTER_OR_DIGIT).some((word) => oneSlip(t, clean(word))))
  ));
}
