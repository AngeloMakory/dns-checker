# DNS & WHOIS Lookup (React + FastAPI)

Web version of the `dns_lookup.ps1` script. Paste domains, URLs or email addresses and get, for each one:

- **A records**, each with its **PTR** (reverse DNS), to identify the server behind the domain
- **NS** records
- **Registrar**, **abuse email/phone** and **ICANN domain status** (via RDAP, the modern WHOIS)

Results fill in live, can be filtered and sorted, copied for a ticket, or downloaded as CSV or aligned text.

## Features

| Feature | Notes |
|---|---|
| Direct input or file | Paste into the box, load a `.txt`/`.csv`, or both |
| Emails, URLs, plain domains | `Name <user@example.com>` becomes `example.com`; `https://example.com/x` becomes `example.com` |
| Defanged input | `example[.]co[.]ke`, `example.[co.ke]`, `example.co.[ke]`, `example(dot)com`, `user[at]example[.]com`, `hxxps://...` |
| De-duplication | Each domain is looked up once. `#` lines are ignored. Non-domains are listed as skipped |
| Custom DNS server | Optional resolver IP (e.g. `8.8.8.8`) instead of the system default |
| WHOIS on/off | Untick for DNS only (faster for big lists) |
| RDAP lookup | The registry's own RDAP server via the IANA bootstrap list, `rdap.org` as fallback |
| Explained blanks | Missing registrar/abuse data comes with a note saying why |
| Domain status | EPP codes as chips; holds and pending-delete are highlighted |
| Export | Copy table, Download CSV (same columns as the PowerShell script), Download aligned text |
| Optional login | HTTP Basic auth for UI and API when `BASIC_AUTH_USER` / `BASIC_AUTH_PASSWORD` are set |

## Stack

React 19 with the React Compiler, TypeScript 6, Vite 8, Vitest 5 and Testing Library, ESLint 10.
FastAPI, Pydantic 2, dnspython, httpx on Python 3.12+ (developed on 3.14).
GitHub Actions runs the checks.

## Requirements

- Python 3.12 or newer
- Outbound DNS (53) and HTTPS (443) from the machine running the backend
- Only for changing the code: Node.js 22.12+ (24 recommended) and [uv](https://docs.astral.sh/uv/)

## Run it locally

Three things run on three ports. Only the first is needed to use the app.

| What | Port | Command |
|---|---|---|
| Backend API, also serves the built web page | 8000 | `uvicorn main:app --port 8000` (in `backend/`) |
| Frontend dev server with live reload | 5173 | `npm run dev` (in `frontend/`) |
| Frontend preview of the built version | 4173 | `npm run preview` (in `frontend/`) |

**Simplest, no uv and no Node.** The zip includes the built web page, so plain Python is enough:

```bash
cd backend
python -m venv .venv
source .venv/Scripts/activate      # PowerShell: .venv\Scripts\Activate.ps1   Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --port 8000       # then open http://localhost:8000
```

**Developer setup** (live reload), two terminals:

```bash
# terminal 1: backend
cd backend && uv sync && uv run uvicorn main:app --reload --port 8000

# terminal 2: frontend, then open http://localhost:5173
cd frontend && npm install && npm run dev
```

The details for each side are below.

## Backend commands

Run these in the `backend/` folder. Use either the `pip` or the `uv` form.

**Install**
```bash
python -m venv .venv && source .venv/Scripts/activate && pip install -r requirements.txt     # pip
pip install -r requirements-dev.txt                                                          # pip, adds pytest and ruff
uv sync                                                                                      # uv, installs everything
```

**Run**
```bash
uvicorn main:app --port 8000                      # pip: serves the API and the built web page
uvicorn main:app --reload --port 8000             # same, restarts when you edit the code
uv run uvicorn main:app --reload --port 8000      # uv form
uvicorn main:app --host 127.0.0.1 --port 8000     # only reachable from this machine
```

Then open http://localhost:8000 for the app, http://localhost:8000/docs for the interactive API docs, and http://localhost:8000/api/health to check it is up.

**Run with the login turned on**
```bash
# Git Bash / Linux / macOS
BASIC_AUTH_USER=analyst BASIC_AUTH_PASSWORD=change-me uvicorn main:app --port 8000
```
```powershell
# PowerShell
$env:BASIC_AUTH_USER="analyst"; $env:BASIC_AUTH_PASSWORD="change-me"; uvicorn main:app --port 8000
```

**Test** (DNS and RDAP are mocked, so no network is needed)
```bash
pytest                       # everything   (uv: uv run pytest)
pytest -q                    # shorter output
pytest tests/test_auth.py    # one file
pytest -k parse              # only tests with "parse" in their name
```

**Lint and format**
```bash
ruff check .            # find problems
ruff check --fix .      # fix what can be fixed automatically
ruff format .           # format the code
ruff format --check .   # check formatting without changing files
```

**Dependencies**
```bash
uv add some-package                                                    # add one; updates pyproject.toml and uv.lock
uv lock --upgrade                                                      # update everything to the newest allowed versions
uv export --frozen --no-dev --no-hashes --no-emit-project -o requirements.txt
uv export --frozen --no-hashes --no-emit-project -o requirements-dev.txt
```
Run the two `uv export` lines after any dependency change so the `pip` route stays in step.

## Frontend commands

Run these in the `frontend/` folder (Node.js 22.12 or newer).

**Install**
```bash
npm install     # first time, or after changing package.json
npm ci          # exact versions from package-lock.json (what CI uses)
```

**Run**
```bash
npm run dev       # dev server on http://localhost:5173 with live reload; /api goes to the backend on :8000
npm run build     # typecheck, then build the web page into dist/ (the backend serves it at :8000)
npm run preview   # serve the built dist/ on http://localhost:4173, /api also goes to the backend
```

The dev server and preview need the backend running on port 8000. If it runs elsewhere:
```bash
VITE_API_PROXY=http://127.0.0.1:9000 npm run dev        # Git Bash / Linux / macOS
$env:VITE_API_PROXY="http://127.0.0.1:9000"; npm run dev # PowerShell
```

**Test, lint, typecheck**
```bash
npm test                          # run all tests once
npm test -- src/export.test.ts    # one file
npx vitest                        # watch mode: re-runs tests when you save
npm run lint                      # ESLint (React Compiler rules included)
npm run lint -- --fix             # fix what can be fixed automatically
npm run typecheck                 # TypeScript only, no build
```

**Dependencies**
```bash
npm install some-package          # add a library
npm install -D some-package       # add a development-only tool
npm update                        # update within the allowed version ranges
```

After changing the frontend, run `npm run build` so the backend serves the new version.

## Test and lint everything

```bash
cd backend  && uv run ruff check . && uv run ruff format --check . && uv run pytest
cd frontend && npm run typecheck && npm run lint && npm test
```

This is what GitHub Actions runs on every push and pull request.

## Configuration

All optional.

| Variable | Where | Purpose |
|---|---|---|
| `BASIC_AUTH_USER`, `BASIC_AUTH_PASSWORD` | backend | Both set = Basic auth on everything except `/api/health` |
| `FRONTEND_DIST` | backend | Folder with the built UI (default `../frontend/dist`) |
| `VITE_API_PROXY` | frontend dev | Backend URL for the dev proxy (default `http://127.0.0.1:8000`) |

## API

Interactive docs at `/docs` while the backend runs.

| Endpoint | Body | Returns |
|---|---|---|
| `POST /api/parse` | `{ "text": "..." }` | `{ "domains": [...], "skipped": [...] }` |
| `POST /api/lookup` | `{ "domain": "example.com", "server": "8.8.8.8", "whois": true }` | `domain`, `status` (`OK` / `NO_A`), `hosts` (`ip` + `ptr`), `ns`, `registrar`, `abuse_email`, `abuse_phone`, `domain_status`, `whois_note` |
| `GET /api/health` | | `{ "ok": true }` |

## Project layout

```
backend/    main.py (API), normalize.py (input cleanup), lookup.py (DNS + RDAP), auth.py, tests/
frontend/   src/App.tsx, src/components/ResultsTable.tsx, src/useLookupRun.ts, src/api.ts, src/export.ts
.github/    workflows/ci.yml, dependabot.yml
```

## GitHub and QA

See [DEPLOY.md](DEPLOY.md). Deploying to a server is not set up yet.

## Limitations

- Subdomains (`mail.example.com`) get no RDAP data; RDAP covers registered domains only.
- Some ccTLDs have no RDAP server or publish no registrar/abuse details. The note column says which.
- RDAP calls are throttled (3 at a time), so big lists with WHOIS on take longer.
- Up to 2000 domains per run.

## Security

The app makes outbound DNS and HTTPS requests for whoever can reach it. Set `BASIC_AUTH_USER` and `BASIC_AUTH_PASSWORD` for anything that is not localhost, and serve it over HTTPS (Basic auth sends the password with each request).
