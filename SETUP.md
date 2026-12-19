# Setup: get your live data flowing (5 minutes)

Your graph and stats can only be live if GitHub refreshes them for you. That is what the workflow does.
Until it runs once, the cards show a snapshot of your real profile (403 contributions, your pinned repos).

1. Repo must be named exactly `Nikhil-Captainn/Nikhil-Captainn`.
2. Delete the old files, then upload from this zip:
   `README.md`, `SETUP.md`, `assets/`, `scripts/`, and `update-profile.yml`.
3. Put the workflow in its hidden folder (web upload skips hidden folders). Easiest way:
   - Open `update-profile.yml` in your repo, click the pencil (Edit).
   - In the file name box at the top, change it to `.github/workflows/update-profile.yml`
     (type the slashes; GitHub creates the folders). Commit.
   - Or: Add file > Create new file, name it `.github/workflows/update-profile.yml`, paste, commit.
4. Open the **Actions** tab. If asked, click "I understand my workflows, enable them".
   Open **Update profile cards** and press **Run workflow**. About a minute later your live graph,
   snake, stats, languages and pinned repos replace the snapshot. It then refreshes every 15 minutes, so today's contributions show up quickly (GitHub can delay scheduled runs by a few minutes).

## If it still shows the snapshot
- Open the run in the Actions tab. Red X = open it and read the red step; send me that text.
- Permission error on push: Settings > Actions > General > Workflow permissions > "Read and write".
- To include private repos (for example a private PicksyStore repo) in the languages card and stats:
  make a classic token with `read:user` and `repo`, save it as repository secret `PROFILE_TOKEN`, and
  switch on "Private contributions" in your GitHub profile settings.
- Languages: the card adds up all your repos. If that gives fewer than 3 languages it shows the PicksyStore
  repo instead (found automatically by name). If your repo is named differently, set `FEATURED_REPO` in
  the workflow file to its exact name.
