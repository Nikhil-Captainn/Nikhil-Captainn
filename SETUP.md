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

## Updating your numbers by hand (monthly)

Open `scripts/manual.json` on GitHub, click the pencil icon, and type your numbers from your profile page:

```json
{ "followers": 120, "repos": 14, "stars": 3, "commits": 450, "prs": 12, "issues": 2, "langs": [] }
```

Leave a value as `null` and the card shows an automatic figure instead (active days, pinned repos and so on), so it never looks empty. If the GitHub Action is working, its live numbers win over these.
For the language bar you can also fill `langs`, for example `[{"name":"JavaScript","pct":60},{"name":"Python","pct":40}]`.

## Easter egg

The 28 July square looks normal and the snake goes around it until the very end. When only 5 squares are left it turns rainbow, and the snake eats it last. Then the snake scatters.

## Streak

`manual.json` has a `currentStreak` number. It is only used while the card shows a snapshot. Once the Action syncs, your real streak from GitHub is used. Change it to whatever your profile shows.
