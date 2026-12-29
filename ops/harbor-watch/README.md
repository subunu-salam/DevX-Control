# harbor-watch

Keeps DevX Harbor's Harbormaster checking every 5 minutes, even when nobody has Harbor open.
This repo holds only the schedule, no code, so it can stay public (GitHub Actions is free for public repos).
The secrets below are never shown, not even to people who can see the repo.

## Set up (about 3 minutes)

1. Create a new **public** repo called `harbor-watch` and upload this folder (including `.github/workflows/watch.yml`).
2. In the repo: **Settings > Secrets and variables > Actions > New repository secret**:
   - `CRON_SECRET`: the same value as `CRON_SECRET` in the Vercel project settings.
   - `WA_CONTACTS` (optional, recommended): one line per person, number then CallMeBot key, e.g.
     ```
     +919876543210 123456
     +971501234567 654321
     ```
     Used only when Harbor itself stops answering.
3. Optional, under **Variables**: `HARBOR_URL` if Harbor moves (default `https://devx-harbor.vercel.app`).
4. **Actions** tab > Harbor watch > **Run workflow** once to test. Harbormaster in Harbor should then say
   "Watching: last check a few seconds ago from github-actions".

GitHub can delay scheduled runs by a few minutes when it is busy, so checks land every 5 to 15 minutes.
