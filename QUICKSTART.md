# Quick start

Pick ONE way to run it, easiest first. Commands work in Git Bash and in PowerShell.
`README.md` has the details and `DEPLOY.md` covers GitHub and QA.

## First, put the project in your folder

Open a terminal inside your `dns-checker` folder and extract the zip one level up, so it lands in that folder.

Git Bash (it has no `Expand-Archive`, so call PowerShell from it):
```bash
powershell.exe -Command "Expand-Archive -Path 'C:\path\to\dns-checker-react.zip' -DestinationPath .. -Force"
ls
```

PowerShell:
```powershell
Expand-Archive -Path "C:\path\to\dns-checker-react.zip" -DestinationPath .. -Force
dir
```

Or in Explorer: right-click the zip > Extract All, into the folder that contains `dns-checker`, and merge when asked.

You should see `backend`, `frontend`, `README.md` ...

## Way 1: Python only (no uv, no Node)

The zip already contains the built web page (`frontend/dist`), so only Python is needed.

Check you have Python 3.12 or newer:
```bash
python --version
```
If it is not found, or it opens the Microsoft Store, install it, then close and reopen the terminal:
```bash
winget install Python.Python.3.12
```

Then, in the project folder:
```bash
cd backend
python -m venv .venv
source .venv/Scripts/activate
pip install -r requirements.txt
uvicorn main:app --port 8000
```

Open http://localhost:8000. Stop with `Ctrl+C`.

Next time you only need:
```bash
cd backend
source .venv/Scripts/activate
uvicorn main:app --port 8000
```

(PowerShell: activate with `.venv\Scripts\Activate.ps1`. Linux/macOS: `source .venv/bin/activate`.)

## Way 2: Developer setup (live reload, needs uv and Node)

Only if you plan to change the code.

```bash
winget install astral-sh.uv
winget install OpenJS.NodeJS.LTS
```
Close and reopen the terminal, then use two terminal windows in the project folder.

Window 1, the API:
```bash
cd backend
uv sync
uv run uvicorn main:app --reload --port 8000
```

Window 2, the web page:
```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

## Tests (optional)

```bash
cd backend && pytest                    # Way 1: after "pip install -r requirements-dev.txt"
cd backend && uv run pytest             # Way 2
cd ../frontend && npm test              # Way 2
```

## Handy commands

Backend (in `backend/`):
```bash
uvicorn main:app --reload --port 8000          # run, restart on code changes (uv: put "uv run" in front)
BASIC_AUTH_USER=analyst BASIC_AUTH_PASSWORD=change-me uvicorn main:app --port 8000   # run with the login on
pytest                                         # tests
ruff check --fix . && ruff format .            # lint and format
```

Frontend (in `frontend/`):
```bash
npm run dev        # dev server on :5173 with live reload (needs the backend on :8000)
npm run build      # build the web page; the backend then serves it at :8000
npm run preview    # try the built version on :4173
npm test           # tests        (npx vitest = watch mode)
npm run lint -- --fix
```

All of them, with explanations: `README.md`, sections "Backend commands" and "Frontend commands".

## Put it on GitHub

Create an empty repository on github.com (no README), then, in the project folder:

```bash
git init -b main
git add .
git commit -m "DNS & WHOIS lookup"
git remote add origin https://github.com/YOUR-USER/dns-checker.git
git push -u origin main
```

GitHub Actions now checks every push and pull request by itself. (`frontend/dist` is not committed; CI builds its own.)

## QA

- Run the checks on demand: GitHub Actions > **CI** > **Run workflow**.
- Manual checklist: `DEPLOY.md`, section 3.

## If something goes wrong

| Problem | Fix |
|---|---|
| `python` not found, or the Store opens | `winget install Python.Python.3.12`, then reopen the terminal |
| `source .venv/Scripts/activate` says no such file | You are not in the `backend` folder, or the `python -m venv .venv` step did not finish |
| `pip install` fails | Check `python --version` is 3.12 or newer |
| Page says "Can't reach the API" | The `uvicorn` window is not running, or is not on port 8000 |
| "address already in use" | Another copy is running. Stop it with `Ctrl+C` |
| `uv` not found | Skip it and use Way 1 |
| GitHub push asks for a password | Use a personal access token, or sign in through Git Credential Manager |
