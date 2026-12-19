# Setup (5 minutes)

Your profile repo is `Nikhil-Captainn/Nikhil-Captainn`.

1. Upload everything from this zip (drag all files and folders into "Add file > Upload files").
   Say yes to replacing README.md, assets and scripts. Commit.
2. Add the workflow file: "Add file > Create new file", name it `.github/workflows/update-profile.yml`
   (type the slashes), paste the content of `update-profile.yml` from this zip. Commit.
   If you already have this file from an older version, just replace its content.
3. Open the **Actions** tab. If asked, click "I understand my workflows, enable them".
   Open **Update profile cards** and press **Run workflow**. About a minute later your snake,
   calendar, stats, languages and repos show your real data. It then refreshes every 3 hours by itself.

## If something still shows the snapshot or empty numbers
- Open the run in the Actions tab. Red X = open it and read the red step; send me that text.
- Permission error on push: Settings > Actions > General > Workflow permissions > "Read and write".
- For full stats (private work, private repos like PicksyStore): make a classic token at
  https://github.com/settings/tokens/new with `read:user` and `repo`, save it as a repository
  secret named `PROFILE_TOKEN` (Settings > Secrets and variables > Actions), then run the workflow again.
  Also switch on "Private contributions" in your GitHub profile settings.
- Languages: the card adds up all your repos. If that gives fewer than 3 languages it shows the
  PicksyStore repo instead (found by name). If your repo has another name, set `FEATURED_REPO`
  in the workflow file to its exact name.
