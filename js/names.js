/* Name rules, shared by the browser and the server (functions/api), so both always agree.

   Display names (the big name on cards): most of the world's writing is fine, Japanese, Korean, Chinese, Cyrillic, Greek,
   Arabic letters, accents and emoji included. What is refused is what makes a name huge or hard to read:
     - the Arabic ligature characters that draw a whole phrase as one giant glyph (Arabic Presentation Forms, such as ﷽),
       and other scripts whose single characters are very wide or tall (cuneiform, hieroglyphs, and a few others),
     - stacks of accent marks on one letter ("Zalgo" text),
     - invisible and direction-changing characters, and control characters.
   Length: 1 to 20 characters as you see them (an emoji or a letter with its accent counts as one), and at most 64 code units.

   @usernames stay simple (3 to 20 of a to z, 0 to 9 and _) so friends can type them to add you.

   The profanity filter does not refuse names. It masks them with asterisks, only for viewers who have the filter on. */
(function () {
  'use strict';

  const DISPLAY_MAX = 20;          // characters as seen
  const DISPLAY_MAX_UNITS = 64;    // UTF-16 code units, an outer bound for very long emoji sequences
  const MAX_MARKS = 3;             // accent marks in a row on one letter (Thai and Hindi need up to about 3)
  const USER_RE = /^[a-z0-9_]{3,20}$/;

  // Blocks whose characters draw far larger than a letter.
  const HUGE = [
    [0xFB50, 0xFDFF],   // Arabic Presentation Forms-A (﷽, ﷺ and other whole-phrase ligatures)
    [0xFE70, 0xFEFF],   // Arabic Presentation Forms-B
    [0x12000, 0x1254F], // Cuneiform, its numbers and early dynastic signs
    [0x13000, 0x1345F], // Egyptian hieroglyphs and their format controls
    [0x14400, 0x1467F], // Anatolian hieroglyphs
    [0x16800, 0x16A3F], // Bamum supplement
    [0x1D000, 0x1D24F], // musical and Byzantine symbol blocks that draw very tall
    [0xA9C1, 0xA9CD],   // Javanese punctuation (very wide ornaments such as ꧅)
    [0x0BF3, 0x0BFA],   // Tamil symbols such as ௵ and ௸
    [0x2E3A, 0x2E3B]    // two- and three-em dashes
  ];
  const inHuge = (cp) => HUGE.some(([a, b]) => cp >= a && cp <= b);

  const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const graphemes = (s) => (seg ? Array.from(seg.segment(s), (x) => x.segment) : Array.from(s));

  // Cleans and checks a display name. Returns { ok, name, error }. name is the cleaned form to store.
  function checkDisplay(input) {
    let s = String(input == null ? '' : input).normalize('NFC');
    // Invisible, direction-changing and control characters are dropped, and runs of spaces become one space.
    // U+200D (zero-width joiner) is kept, since emoji such as families and flags need it.
    s = s.replace(/[\p{Cc}\p{Co}\p{Cs}]/gu, '').replace(/(?!‍)\p{Cf}/gu, '').replace(/\s+/gu, ' ').trim();
    if (!s) return { ok: false, name: '', error: 'Pick a name.' };
    for (const ch of s) {
      if (inHuge(ch.codePointAt(0))) return { ok: false, name: s, error: 'That name has a character that draws too big. Try other characters.' };
    }
    if (new RegExp(`\\p{M}{${MAX_MARKS + 1},}`, 'u').test(s)) return { ok: false, name: s, error: 'Too many accent marks on one letter.' };
    if (graphemes(s).length > DISPLAY_MAX || s.length > DISPLAY_MAX_UNITS) return { ok: false, name: s, error: `Names are up to ${DISPLAY_MAX} characters.` };
    return { ok: true, name: s, error: '' };
  }

  const checkUsername = (u) => USER_RE.test(String(u || ''));
  // Names nobody can take at sign-up or by renaming (the admin account keeps its own).
  const RESERVED = ['admin', 'administrator', 'meh', 'myearhertz', 'support', 'moderator', 'mod', 'mods', 'staff', 'official', 'system', 'root'];
  const reserved = (u) => RESERVED.includes(String(u || '').toLowerCase());

  /* ---------- the profanity filter for names ---------- */
  // Strong words are masked wherever they appear in a name, so "xXshitXx" and "fuck_you" are caught.
  // Words that also sit inside ordinary names (Dickson, Dickens) are masked only when they stand alone,
  // with any non-letter around them ("dick_123", "big dick").
  const STRONG = ['fuck', 'shit', 'bitch', 'asshole', 'cunt', 'faggot', 'nigger', 'nigga'];
  const ALONE = ['dick', 'bastard', 'retard'];
  const STRONG_RE = new RegExp('(' + STRONG.join('|') + ')', 'giu');
  const ALONE_RE = new RegExp('(?<!\\p{L})(' + ALONE.join('|') + ')(s|ed|ing)?(?!\\p{L})', 'giu');
  const stars = (m) => '*'.repeat(Array.from(m).length);
  const maskName = (text) => String(text == null ? '' : text).replace(STRONG_RE, stars).replace(ALONE_RE, stars);

  const NAMES = { checkDisplay, checkUsername, reserved, maskName, limits: { DISPLAY_MAX, DISPLAY_MAX_UNITS, MAX_MARKS, USER_RE } };
  if (typeof module !== 'undefined' && module.exports) module.exports = NAMES;
  if (typeof window !== 'undefined') { window.AT = window.AT || {}; window.AT.names = NAMES; }
})();
