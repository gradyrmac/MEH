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
