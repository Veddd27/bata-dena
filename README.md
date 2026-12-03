# Bata Dena

Tell it in plain words what you care about in a cricket match ("Kohli aaye toh bata dena", "wake me only if it gets close"). It replays a real match and pings you only when that happens or the game is about to turn, says why, and catches you up in 15 seconds.

> Problem, architecture, model, proof and production design sections are filled in as features land.

## Run locally

Requirements: Node 20+, Python 3.12, git, Vercel CLI (`npm i -g vercel`).

```powershell
npm install
copy .env.example .env.local   # then fill in OPENAI_API_KEY and OPENAI_MODEL
npm run dev                    # UI only, http://localhost:5173
vercel dev                     # UI + /api functions, http://localhost:3000
npm test
```

### Python (offline ML, `ml/`)

```powershell
py -3.12 -m venv ml/.venv
ml\.venv\Scripts\python -m pip install -r ml/requirements.txt
```

The venv and `ml/data/raw/` are gitignored.
