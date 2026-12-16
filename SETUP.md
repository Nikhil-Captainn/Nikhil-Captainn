# Setup (5 minutes)

1. Repo must be named exactly like your username: `Nikhil-Captainn/Nikhil-Captainn`.
2. Delete the old files from the repo, then upload everything from this zip:
   `README.md`, `SETUP.md`, `assets/`, `scripts/`.
3. The workflow file lives in a hidden folder and web upload often skips it.
   Create it by hand: **Add file > Create new file**, type the name
   `.github/workflows/update-profile.yml`, paste the contents of that file from this zip, commit.
4. Open the **Actions** tab. If asked, click "I understand my workflows, enable them".
   Open **Update profile cards** and press **Run workflow**. After about a minute your real
   contribution calendar, snake, stats and languages replace the "Syncing..." placeholders.
   It then refreshes itself every 8 hours.
5. Optional, to count private contributions: create a classic token with `read:user`, save it as a
   repository secret named `PROFILE_TOKEN`.

If the Action fails with a permission error: Settings > Actions > General > Workflow permissions >
"Read and write permissions".
