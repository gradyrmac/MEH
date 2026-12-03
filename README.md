# Tonewright

A free, in-browser tone lab for musicians. It is plain HTML, CSS and JavaScript with no build step.

## Files that matter

- `index.html`: the one page. Everything loads from here.
- `js/`, `css/`: the app. Load order is set in `index.html`.
- `audio/piano_a4.mp3`: the piano sample, pitched to every note.
- `img/bliss.png`: the Windows XP theme wallpaper.
- `_headers`: security headers for Cloudflare Pages.

## Before you deploy: connect the feedback form (Web3Forms)

1. Sign up at web3forms.com with the email that should receive feedback, then copy your access key.
2. Open `js/app.js` and replace `YOUR_WEB3FORMS_ACCESS_KEY` in the line `const WEB3FORMS_KEY = ...`.
3. Until you do, the form shows "Feedback is not connected yet" and sends nothing.

## Deploy on Cloudflare Pages

1. In the Cloudflare dashboard, go to Workers & Pages, then Create, then Pages.
2. Choose Upload assets (drag in this folder) or connect a GitHub repo.
3. Build command: leave it empty. Build output directory: `/` (or the folder root).
4. Once it is live, add your own domain under the project's Custom domains.
5. Check the piano and tuner on the live https address. The microphone only works over https.

## Notes

- Nothing is saved on a server. Share links carry your setup in the link itself.
- Everything the feedback form sends goes to Web3Forms, then to your inbox.

## Balance: levels, XP, Brots and prices

Every number that sets how the game plays lives in `js/balance.js`: the level curve, XP and Brots from play, streak and referral rewards, badge goals, Shop prices, unlock levels and the level track. The profile, Shop, level track and FAQ all read from it, so change a number there and the rest follows.

After any change, run `node tests/balance.test.js`. It checks that the level curve keeps rising, that every unlock has a line on the level track, that every priced theme has its colours in `css/themes.css`, and that the Shop, profile and FAQ have no typed-in balance numbers.

## Accounts and friends (server)

The server runs as Cloudflare Pages Functions in `functions/`. Accounts, sessions, progress saves and friends live in a D1 database.

1. **Database:** the database is called `meh`. Its tables are in `functions/schema.sql`. They are already created. The file is safe to run again.
2. **Binding (required):** in Cloudflare, open Workers & Pages, then your MEH project, then Settings, then Bindings (or Functions). Add a D1 database binding with variable name `DB` and database `meh`. Save, then redeploy. Without this, sign-up, sign-in, saves and friends return an error. The rest of the site still works.
3. **Before launch:** turn off `PREVIEW_MAX` and set `PREVIEW_BROTS` to 0 in `js/sec-profile.js`. Add sign-in rate limiting and password reset (needs Resend).

Endpoints: `/api/signup`, `/api/login`, `/api/logout`, `/api/me`, `/api/save` (GET and POST), `/api/friends` (GET, and POST with `action`: `request`, `accept` or `remove`).
