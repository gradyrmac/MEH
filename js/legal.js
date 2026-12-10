/* Legal rules shared by the browser and the server (functions/api), so both always agree (Round 31).

   TERMS_VERSION: the date of the current Terms of Service and Privacy Policy. When it changes, signed-in players are
   asked to agree again before they keep using their account.

   Age: MEH accounts are for people 13 and older. We ask for a birth month and year (never the day), keep only the
   age group ('13-17' or '18+'), and never store the birth date itself. */
(function () {
  const TERMS_VERSION = '2026-12-10';
  const MIN_AGE = 13;

  // Whole years old on `now`, counting a birthday month as already reached (the most generous reading).
  function ageFrom(year, month, now = new Date()) {
    year = Number(year); month = Number(month);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
    const y = now.getUTCFullYear(), m = now.getUTCMonth() + 1;
    if (year < y - 120 || year > y) return null;
    return y - year - (month > m ? 1 : 0);
  }
  // '13-17', '18+', 'under' (younger than 13) or null (not a real date).
  function ageBand(year, month, now) {
    const a = ageFrom(year, month, now);
    if (a == null) return null;
    return a < MIN_AGE ? 'under' : a < 18 ? '13-17' : '18+';
  }

  const LEGAL = { TERMS_VERSION, MIN_AGE, ageFrom, ageBand };
  if (typeof module !== 'undefined' && module.exports) module.exports = LEGAL;
  if (typeof window !== 'undefined') { window.AT = window.AT || {}; window.AT.legal = LEGAL; }
})();
