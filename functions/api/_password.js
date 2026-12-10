import COMMON from './_common_passwords.js';

// Password rules (Round 32): 8 to 200 characters, not one of the 20,000 most common passwords, not your username,
// and not one character over and over. Returns an error message, or '' when the password is fine.
export function passwordProblem(password, username = '') {
  const p = String(password || '');
  if (p.length < 8 || p.length > 200) return 'Password needs 8 or more characters.';
  const low = p.toLowerCase();
  if (COMMON.has(low)) return 'That password is too common, and easy to guess. Pick something else.';
  const u = String(username || '').toLowerCase();
  if (u && u.length >= 3 && low.includes(u)) return "Your password can't contain your username.";
  if (/^(.)\1+$/.test(p)) return "Your password can't be one character repeated.";
  if (/^(?:0123456789|1234567890|abcdefghij|qwertyuiop)/i.test(p) && p.length < 12) return 'That password is too easy to guess. Pick something else.';
  return '';
}
