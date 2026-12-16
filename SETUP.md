# Setup (5 minutes)

1. The repo must be named exactly like your username: `Nikhil-Captainn/Nikhil-Captainn`.
2. Delete the old files from the repo, then upload everything from this zip:
   `README.md`, `SETUP.md`, `assets/`, `scripts/`.
3. The workflow lives in a hidden folder and web upload often skips it. Create it by hand:
   **Add file > Create new file**, type the name `.github/workflows/update-profile.yml`,
   paste the contents of that file from this zip, commit.
4. Open the **Actions** tab. If asked, click "I understand my workflows, enable them".
   Open **Update profile cards** and press **Run workflow**. After about a minute your real
   contribution calendar, snake, stats, languages and latest repositories replace the
   "Syncing..." placeholders. It then refreshes itself every 8 hours.

## If the graph is still empty
- The calendar is read from the same public graph you see on your profile. If your profile graph
  shows green but the card is empty, the Action has not run yet (or it failed: open the run in the
  Actions tab and read the red step).
- If most of your work is in PRIVATE repos, turn on
  **Profile > Contribution settings > "Private contributions"** on GitHub so they show on the graph.
- For stats that include private work, create a classic token with `read:user` and save it as a
  repository secret named `PROFILE_TOKEN`.
- Permission error on push: Settings > Actions > General > Workflow permissions >
  "Read and write permissions".
