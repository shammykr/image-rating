# Interior Image Rating

A small website where friends sign in with Google and rate room images from 1 (worst) to 5 (best) on four things:

| Rating | Question | 1 | 5 |
|---|---|---|---|
| **Overall design** | How good is the room’s design as a whole? | Very poor | Excellent |
| **Color combination** | Do the colors and materials work well together? | Clashing | Harmonious |
| **Layout and function** | Is the furniture well placed and the space practical to use? | Awkward | Well planned |
| **Photo quality** | Is the photo itself sharp, well lit and well framed? | Very poor | Excellent |

All four are required before a rating can be submitted.

- **Friends** sign in with Google, see one image at a time, and rate it. Progress is saved per account, so they can stop anytime and continue later on any device.
- **You (admin)** upload images on `/admin`, hide images you no longer want rated, and see per-image averages on `/admin/results`, with CSV downloads.
- **Which image comes next:** an image the friend hasn't rated, choosing the one with the fewest ratings overall. New uploads get picked up quickly.

**Stack:** Next.js on Vercel, plus Supabase for Google sign-in, the Postgres database and image storage. Free tiers are enough.

---

## Setup (about 30–45 minutes, one time)

You'll need accounts on **GitHub**, **Vercel**, **Supabase** and **Google Cloud**. All four are free.

### 1. Create the Supabase project

1. Go to [supabase.com](https://supabase.com), create a new project, and save the database password somewhere.
2. When it's ready, open **SQL Editor → New query**.
3. Open `supabase/schema.sql` from this repo. At the bottom, **change `replace-me@example.invalid` to the Google email you'll sign in with.** This makes you the admin.
4. Paste the whole file into the editor and click **Run**. You should see "Success". (It's safe to run again later.)
5. Open **Project Settings → API** (or **API Keys**) and copy:
   - the **Project URL** (`https://xxxx.supabase.co`)
   - the **anon** / **publishable** key

### 2. Create Google sign-in keys

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and create a project (e.g. "Image Rating").
2. Open **APIs & Services → OAuth consent screen** (it may be called **Google Auth Platform**):
   - App name: e.g. "Interior Image Rating". Add your email as the support and contact email.
   - Audience / user type: **External**.
   - Scopes: you don't need to add any. Email and profile are included by default.
   - **Publish the app** (Audience → *Publish app*). While it's in "Testing" mode, only test users you add by hand can sign in.
3. Open **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**
   - **Authorized redirect URIs:** `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`. The exact URL is shown in Supabase under Authentication → Providers → Google.
   - Click Create, then copy the **Client ID** and **Client secret**.

### 3. Turn on Google sign-in in Supabase

1. Supabase → **Authentication → Sign In / Providers → Google**: enable it, paste the Client ID and Client secret, and save.
2. Supabase → **Authentication → URL Configuration** (for now, localhost only. You'll add the Vercel URL in step 5):
   - **Site URL:** `http://localhost:3000`
   - **Redirect URLs:** add `http://localhost:3000/**`

### 4. Deploy on Vercel

1. In [vercel.com](https://vercel.com): **Add New → Project →** import this repo. Vercel detects Next.js automatically.
2. Under **Environment Variables**, add:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | your Supabase Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | your anon / publishable key |

3. Click **Deploy**. Every later push to `main` deploys automatically. When it finishes, copy your site URL (e.g. `https://image-rating-xxxx.vercel.app`).

> These two values are safe to put in the browser. All security is enforced by the database rules in `schema.sql`. Never put the `service_role` / secret key in this app.

### 5. Point Supabase at your Vercel URL

Supabase → **Authentication → URL Configuration**:
- **Site URL:** your Vercel URL, e.g. `https://image-rating-xxxx.vercel.app`
- **Redirect URLs:** add `https://image-rating-xxxx.vercel.app/**` (keep the localhost one too)

Without this step, signing in on the live site sends you back to localhost.

### 6. Add images and share

1. Open your site and sign in with your admin Google account.
2. Go to **Images** and drag in your room photos. They're resized to max 1600px before upload.
3. Share the site link with friends.

> **Tell friends to open the link in Chrome or Safari.** Google blocks sign-in inside the built-in browsers of Instagram, Snapchat, LinkedIn and similar apps. The site detects this and shows a note, but a heads-up helps.

---

## Running locally

```bash
cp .env.example .env.local   # then fill in the two values
npm install
npm run dev                  # http://localhost:3000
```

## Upgrading an existing database

If your database was set up with an earlier version of `schema.sql`, run these once each in the SQL Editor, in order. Each is safe to run more than once:

| File | What it does |
|---|---|
| `supabase/migrations/002_single_score.sql` | Replaces the old four rating columns with one `score` (only needed if you set up the 4-question version) |
| `supabase/migrations/003_duplicate_check.sql` | Stops the same image file from being uploaded twice |
| `supabase/migrations/004_leaderboard.sql` | Adds the public leaderboard and the "show my name" setting |
| `supabase/migrations/005_four_ratings.sql` | Switches to the four ratings above. **Deletes all existing ratings** (download the raw CSV first if you want a copy). Images are kept |
| `supabase/migrations/006_image_metadata.sql` | Adds image metadata import (and the photo credit on the rating page). Deletes nothing |
| `supabase/migrations/007_rating_time.sql` | Saves how long each image was on screen before Submit. Deletes nothing |

### Details: 4-question version

If you ran the earlier `schema.sql` (with distortion / harmony / lighting / layout), run `supabase/migrations/002_single_score.sql` once in the SQL Editor. It replaces the four columns with one `score` column, and existing ratings keep their rounded average. Safe to run more than once.

## Admin tips

- **Add another admin:** in Supabase SQL Editor run
  `insert into public.admins (email) values ('friend@gmail.com');`
- **Leaderboard** (`/leaderboard`, everyone signed in): ranking by number of ratings, first name + last initial only, never emails or scores. Each person can switch off "Show my name on the leaderboard" to appear as "Anonymous rater". The rating page also shows a short line like "You're #4 of 9. 6 more ratings to pass Hannah K."
- **Raters page** (`/admin/raters`): who is rating and how. For each person:
  - progress on the images currently shown to raters, and how often they give each Overall design score (their "fingerprint"); all stats on this page use the Overall design rating
  - **Generous / Tough:** how far, on average, their score is above or below everyone else's average on the same images
  - **Agreement:** the average size of that gap
  - ratings per day over the last 14 days

  Generous/Tough and Agreement appear once someone shares at least 3 images with other raters.
- **Time per rating:** the rating page measures how long each image is on screen before Submit (paused while the browser tab is hidden). The Raters page shows each person's median time per image and total time, flags anyone whose median is under 3 seconds (over 10+ ratings) as "Very fast", and can sort by fastest or slowest. Ratings saved before this was added get an estimate from the gap since that person's previous rating (gaps over 5 minutes count as breaks). The Results page and averages CSV show the median time per image (`median_seconds`); the raw CSV has `seconds_taken` per rating (empty for older ratings).
- **Image metadata:** on the Images page, **Import metadata CSV** takes a CSV with a `file` (or `filename`) column, e.g. `images/bathroom_01.jpg`. Each row is matched to the uploaded image with the same file name (the folder part is ignored), and its other columns are saved on the image. They appear in both CSV downloads as `meta_<column>` (e.g. `meta_room_type`, `meta_author`). Upload the images first, then import; importing again replaces earlier metadata. If the CSV has `author`, `license` and `source_page` columns, the rating page shows a photo credit (author and license, never the title).
- **Duplicate uploads:** each upload stores a fingerprint (SHA-256) of the original file, and uploading the exact same file again is skipped, even if it's renamed. An edited, cropped or re-saved copy counts as a different file. Images uploaded before this check existed have no fingerprint and aren't compared.
- **Hide vs delete:** hiding an image stops it being shown to raters but keeps its ratings. To remove an image completely, delete its row in Supabase → Table Editor → `images` (its ratings are deleted with it), and the file under Storage → `images`.
- **Downloads:**
  - *Averages CSV:* one row per image: number of ratings, then the average and standard deviation of each of the four ratings.
  - *Raw CSV:* one row per rating, with rater name and email. Use it for your own statistics, e.g. rater agreement.
- **SQL you can run in Supabase:**
  ```sql
  select * from image_stats order by avg_score desc nulls last;
  ```
- **Supabase free projects pause after about a week without activity.** Click *Restore* in the dashboard if the site stops loading data.

## Project layout

```
supabase/schema.sql          tables, security rules, next_image() picker, image_stats view, storage bucket
supabase/migrations/         upgrades for databases set up with an earlier version
src/lib/supabase.ts          Supabase client + helpers
src/lib/useAuth.ts           session / admin state, Google sign-in, in-app browser check
src/lib/scale.ts             the four ratings: names, questions and 1/5 labels
src/app/page.tsx             landing + sign in
src/app/rate/page.tsx        rating screen
src/app/admin/page.tsx       upload / hide images (admin)
src/app/admin/results/...    averages table + CSV downloads (admin)
src/app/leaderboard/page.tsx  public leaderboard + show-my-name switch
src/lib/leaderboard.ts       leaderboard data and the "You're #4" sentence
src/app/admin/raters/page.tsx  raters: podium, score fingerprint, generous/tough, agreement, activity (admin)
src/lib/raterStats.ts        how the rater numbers are calculated
```

To change the wording of the four ratings, edit `src/lib/scale.ts` (the database column names stay the same).
