# Setup (about 10 minutes, one time)

The cards that must be live (snake and calendar, stats, languages, repos) are now drawn by a tiny
Vercel function every time someone opens your profile. Fresh GitHub data, at most 20 seconds old.
No more GitHub Actions, so no more bot commits in your repo.

## 1. Update your profile repo
Repo: `Nikhil-Captainn/Nikhil-Captainn`
1. Delete the old workflow so it stops committing: open `.github/workflows/update-profile.yml`,
   click the bin icon, commit. Also delete `scripts/generate.mjs` and `scripts/seed.json` if they exist.
2. Upload everything from this zip (drag all files and folders into "Add file > Upload files").
   Say yes to replacing README.md and assets. Commit.

## 2. Make a GitHub token (lets the function read your stats, private work too)
1. Open https://github.com/settings/tokens/new (classic token).
2. Note: `profile-live`. Expiration: No expiration. Tick `read:user` and `repo`.
3. Generate, copy the token (starts with `ghp_`). Keep it secret.

## 3. Deploy on Vercel
1. Go to https://vercel.com and sign in with GitHub.
2. Add New > Project > import `Nikhil-Captainn`.
3. Project Name: `nikhil-live`. Framework Preset: Other. Leave build settings empty.
4. Environment Variables: Name `PROFILE_TOKEN`, Value = your token. Add.
5. Deploy. Wait for the confetti.

## 4. Check it
Open https://nikhil-live.vercel.app/api/card?name=debug
You should see your real numbers (contributions, commits, followers...). If "warnings" is not empty,
send me that text. Then open your profile and refresh: every refresh loads fresh data.

If Vercel gave you a different address than `nikhil-live.vercel.app`, edit README.md on GitHub and
replace that text (4 places per card, use Ctrl+H in the editor) with your address.

## Good to know
- Switch on "Private contributions" in GitHub profile settings so private work shows in the graph.
- GitHub decides which day a contribution belongs to, and my calendar uses GitHub's own data, so it
  matches your profile graph exactly.
- The animations (name reveal, typing titles, snake) replay on a loop, so they play whenever someone
  scrolls to them. GitHub README pages cannot detect scrolling, so a loop is the only way.
