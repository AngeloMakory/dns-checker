# GitHub and QA

Deploying to a server is not set up yet. This covers pushing the code to GitHub, the automatic checks, and manual QA.

## 1. Push to GitHub

Create an empty repository on github.com (no README), then in the project folder:

```bash
git init -b main
git add .
git commit -m "DNS & WHOIS lookup: React + FastAPI"
git remote add origin https://github.com/OWNER/dns-checker.git
git push -u origin main
```

With the GitHub CLI instead: `gh repo create OWNER/dns-checker --private --source . --push`.

What GitHub does from then on:

- **CI** (`.github/workflows/ci.yml`) runs on every push to `main` and every pull request: backend lint, format check and tests, then frontend typecheck, lint, tests and build.
- **Dependabot** (`.github/dependabot.yml`) opens weekly pull requests for npm, uv and GitHub Actions updates.

One-time setting: Settings > Branches > add a rule for `main` that requires the CI checks to pass before merging.

`frontend/dist` (the built web page) is not committed. CI builds its own, and the zip ships one only so the app runs without Node.

## 2. Run the checks on demand

Actions tab > **CI** > **Run workflow**, then pick the branch.

## 3. Manual QA checklist

Run the app (Way 1 or Way 2 in `QUICKSTART.md`) and go through this:

- With `BASIC_AUTH_USER` and `BASIC_AUTH_PASSWORD` set, the browser asks for the username and password, and a wrong password is refused.
- Paste a mixed list and run it: a plain domain, `user@example.com`, `Name <user@example.com>`, `example[.]co[.]ke`, `hxxps://example[.]com/login` and a line of nonsense. The nonsense is listed as skipped, defanged and email forms resolve to their domains, and nothing appears twice.
- A well-known domain shows IPs with reverse DNS under each, name servers, registrar, an abuse email and domain status.
- A `.ke` domain: the result either shows registrar data or a note saying why not.
- A domain that does not exist shows "No A record" and a note.
- With a DNS server entered (for example `1.1.1.1`) the results still come back. With a value that is not an IP, the form refuses it.
- Untick the RDAP option: the registrar, abuse and status columns disappear and the run is faster.
- Stop works mid-run (use a list of 50 or more), and the remaining rows say "Not run".
- Copy table, Download CSV and Download text give files that open correctly, and the CSV opens in Excel with the same columns as the PowerShell script.

## 4. Before it goes on a server

Notes for when you provision one:

- Python 3.12 or newer, `pip install -r backend/requirements.txt`, and `uvicorn main:app --host 127.0.0.1 --port 8000` from the `backend` folder. The built web page must be in `frontend/dist` (it is in the zip), or set `FRONTEND_DIST` to its folder.
- Set `BASIC_AUTH_USER` and `BASIC_AUTH_PASSWORD` (long random password). Without them anyone who can reach the server can use it.
- Put HTTPS in front with a reverse proxy, because Basic auth sends the password with every request.
- Allow outbound DNS (53) and HTTPS (443).
- Keep it running with a service manager such as systemd.
