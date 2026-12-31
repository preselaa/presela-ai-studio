# Presela Studio

A private tool that makes short vertical video ads with VidLab. Live at https://preselaa.github.io/presela-ai-studio/

## Set it up (once)

1. **Login.** Supabase > Authentication > Users > Add user > Create new user. Use the approved email, pick a password, keep "Auto Confirm User" ticked.
2. **VidLab key.** Supabase > Edge Functions > Secrets. Name `VIDLAB_API_KEY`, value your key. It never goes in this repo or the browser.

## What's where

| Path | What it is |
| - | - |
| `index.html`, `assets/` | The website. This is the only copy. GitHub Pages serves the root of `main`. |
| `supabase/functions/studio-api` | The private server. Needs the owner's login for every call. |
| `supabase/functions/studio-hook` | Finishes videos when the page is closed. Every call needs a signature only our database can make. |
| `supabase/functions/_shared` | Shared server code. `rules.js` holds the ad rules, and the website uses the same file. |
| `supabase/migrations` | Every database change, in order. The names match the ones in Supabase. |
| `tests/` | Tests with a fake VidLab. They never spend money. |

## How money is kept safe

- The price always comes live from VidLab. Nothing is made until you tap "Yes, pay".
- Each order has its own number. A double tap, a refresh or a dropped connection gives back the same order. VidLab gets the same `Idempotency-Key` each time, so it can't charge twice.
- If the price went up since you saw it, the order stops and shows the new price.
- The daily limit is checked in the database, one order at a time. The day starts at midnight in Los Angeles.
- A failed video costs $0 and can be tried again once, at a price you see first.
- The writing helper shows the most it can cost on its button. Tapping the button is the yes.

## How finished videos are saved

VidLab calls `studio-hook` when a video is done. The database also checks once a minute while something is being made. The file is copied to the private `studio-library` bucket right away, because VidLab links die after 6 hours. Photos are sent to VidLab as private links that die after 24 hours.

## Choices made while building (Dec 30, 2026)

- **Model:** Wan 4.0 ("Wan 4 Preview" on VidLab) at 480p, 9:16. If it's down, the app picks the cheapest featured model that does sound, photos and 9:16, and says so.
- **Writing model:** the cheapest VidLab text model that can answer in the format the app needs. Uncensored models are skipped.
- **Words on screen** are added in the editor, not by the video model, because video models misspell words.
- **Export** runs on your own device, so it's free. It needs Chrome (phone or computer).
- **Copying a video:** 8 still pictures go to the writing model to learn the timing, then they're deleted. The video itself never leaves your device, and its sound isn't used.
- **Sign-ups:** a lock in the database blocks every new account except one the owner adds in the dashboard. It works even if the dashboard switch is on. To undo: drop the two triggers in `20261231020100_studio_signup_lock.sql`.
- **Old data:** the first six tables and the old bucket are still there, untouched. The app doesn't use the old Kie tables, except to count old videos.
- **Removed:** the old Node server, the `docs` and `public` copies, and their tests. They're still in the git history.
- **Storage:** the meter counts this project's files against the free plan's 1 GB. Supabase may count your other projects in the same organization too.

## Run the tests

Needs Node 22, Postgres 16, PostgREST, ffmpeg and Chrome. Start Postgres on port 55432 with the migrations applied, PostgREST on 54301, `node tests/fakes.mjs`, and the two functions on 54501 and 54502 with the `STUDIO_TEST_*` settings from `supabase/functions/_shared/core.ts`. Then run `node tests/server.test.mjs` and `node tests/ui.test.mjs`.

## Other people's code in here

`assets/vendor` has Mediabunny and its AAC encoder (MPL-2.0). `assets/fonts` has Outfit and Montserrat (OFL). Licenses are next to them.
