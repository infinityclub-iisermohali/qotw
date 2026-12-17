# QOTW — Question of the Week
Infinity Math Club, IISER Mohali. A static site (GitHub Pages) backed by Firebase's free tier.

```
index.html          member portal (login, this week, leaderboard, archive, scoring)
hq-7f3a/index.html  admin console  ← rename this folder to something only you know
js/firebase.js      Firebase config  ← the one file you must edit
js/common.js        scoring formula (BASE, FLOOR), KaTeX, helpers
js/app.js           member portal logic
js/admin.js         admin logic
firestore.rules     security rules  ← paste into Firebase console
```

## One-time setup (~15 min)

### 1. Firebase project
1. [console.firebase.google.com](https://console.firebase.google.com) → **Add project** (skip Analytics).
2. **Build → Authentication → Get started → Sign-in method → Google → Enable.**
3. **Authentication → Settings → Authorized domains → Add** `<your-github-username>.github.io` (and your custom domain if any).
4. **Build → Firestore Database → Create database** → production mode → region `asia-south1` (Mumbai).
5. **Firestore → Rules** → paste the contents of `firestore.rules` → **Publish**.
   If your institute mail domain is not `iisermohali.ac.in`, change it in the rules **and** in `js/firebase.js`.
6. **Project settings → Your apps → Web (`</>`)** → register → copy the `firebaseConfig` values into `js/firebase.js`.

### 2. Make yourself admin
Firestore → **Start collection** `admins` → Document ID = **your email in lowercase** (e.g. `ms25xxx@iisermohali.ac.in`) → add any field (e.g. `name: "Brian"`). Repeat for co-admins.
Admins are managed only here; nobody can grant themselves admin from the site.

### 3. Deploy on GitHub Pages
1. Rename `hq-7f3a/` to something unguessable (e.g. `ops-9xk2q/`). The admin page is not linked from anywhere and is marked `noindex`.
2. Push the folder to a GitHub repo → **Settings → Pages → Deploy from branch → `main` / root**.
3. Member portal: `https://<user>.github.io/<repo>/`. Admin: `https://<user>.github.io/<repo>/<your-folder>/`.

Real protection is in `firestore.rules`, not the hidden URL: even if someone finds the admin page, the database rejects them unless their email is in `admins`.

## Weekly workflow
1. **Admin → Problems → New problem.** Type LaTeX (live preview) or paste/upload a screenshot. Pick ★1–4, tags, source. Saves as a draft nobody can see.
2. **Go live** → choose the window (default 7 days). The timer starts for everyone.
3. **Grading tab.** Submissions come in as pending.
   - Numerical problems show **answer groups**: mark every "42" correct (or wrong) in one click.
   - Proofs: grade 100 / 75 / 50 / 25 / 0%, add a bonus and optional feedback.
   - ↺ undoes a grade; points and solve counts are corrected automatically.
4. **Close & reveal**: enter the final answer, solution and source. The problem moves to the public archive.
5. The **Announcement** tab sets a banner across the portal.

## Scoring (edit in `js/common.js`)
`points = round(base(stars) × timeFactor × credit%) + bonus`
Base 100 / 200 / 350 / 500 for ★1–4. `timeFactor` falls smoothly from 1.0 at opening to 0.5 at the deadline; the `/#about` page explains it to members and reads the same constants.

## Good to know
- **Free tier:** Spark plan is enough for a club (50k reads/day). Images are compressed in the browser and stored inside the problem document, so Firebase Storage (which needs a billing account) is not used.
- **Answers are never stored in advance.** The "private notes" field is visible only to admins.
- Draft problems are hidden by the rules, not just by the UI.
- Members can edit a pending submission until it is graded or the window closes; the server enforces the deadline.
- Firebase config values are public by design. Optionally restrict the API key to your GitHub Pages domain in Google Cloud Console → Credentials.
