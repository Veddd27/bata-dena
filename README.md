# Bata Dena

**Your friend who watches the match for you.** Live demo: **[bata-dena.vercel.app](https://bata-dena.vercel.app)** (no login, works on a phone)

Most fans can't watch a whole match, and normal score apps alert on events (a wicket, a fifty), so they only tell you what you already missed.
Bata Dena lets you say in plain words what you care about ("Kohli aaye toh bata dena", "wake me only if it gets close").
It pings only when that happens or the game is about to turn, says why, and catches you up in 15 seconds.

![Two phones mid-chase: the normal score app has sent 16 pings, Bata Dena 4](docs/screenshot.png)

The demo replays three real matches (India v Pakistan 2022, the MI v CSK 2019 IPL final, the India v South Africa 2024 World Cup final) on a simulated clock, with a normal score app and Bata Dena side by side.

## How it works

```mermaid
flowchart LR
  subgraph Offline["Offline, once per match (Python, ml/)"]
    CS[("Cricsheet ball-by-ball")] --> WP["Win-probability models"]
    WP --> SIM["Monte Carlo: swing and chai risk per ball"]
    SIM --> JSON[("public/data/matches/id.json<br/>thresholds.json")]
  end

  subgraph Browser["Browser (React)"]
    REQ["Fan types a request"] --> PARSE
    JSON --> TRIG["triggers.js<br/>did a rule match this ball?"]
    RULES["Rules"] --> TRIG
    TRIG --> POL["policy.js<br/>once, quiet hours, snooze,<br/>budget 6, cooldown"]
    POL --> PING["Ping on the phone"]
    PING --> FACTS["facts.js<br/>numbers up to this ball only"]
  end

  subgraph API["Vercel functions (the only place the OpenAI key lives)"]
    PARSE["/api/parse<br/>words to rules"] --> RULES
    FACTS --> NARR["/api/narrate<br/>ping text and catch-up"]
    NARR --> CHECK["factcheck.js<br/>every number must be in the facts"]
  end

  CHECK --> SHEET["15-second catch-up"]
```

- **The language model never decides when to ping and never computes a number.** It does two jobs: turn the fan's words into rules (`/api/parse`) and write the ping text (`/api/narrate`). Both use OpenAI Structured Outputs in strict mode, and every reply is checked at runtime (`src/engine/validate.js`). A failed check gets one retry, then a fallback.
- **Deciding is plain code.** `triggers.js` checks every rule on every ball: player events, match situations ("need ≤ 19 off ≤ 12"), drama level, phases (last over, result) and "every wicket". `policy.js` then decides whether it's OK to interrupt you now, applying in order:
  - each alert once
  - quiet hours
  - snooze
  - at most 6 pings a match
  - a gap of 15 balls between pings
  
  Only a wake-up alert gets through quiet hours and a snooze, and it also skips the 15-ball gap.
- **The narrator can't spoil the match.** It only sees `facts.js`, which stops at the current ball. `factcheck.js` rejects any number not in those facts and any claim the facts don't support ("all out", "hat-trick", "won"). If it fails twice, a plain template is used.
- **It works with no API at all.** Preset requests use stored rules and precached narrations (`scripts/precache.js`). Custom requests fall back to a clarification (parse) or a template (narrate).

## The model

Everything here runs offline on a laptop (`ml/`, Python 3.12, scikit-learn) and ships as static JSON.

- **Data.** Ball-by-ball data for 4,903 men's T20 matches from [Cricsheet](https://cricsheet.org), IPL and T20 internationals.
- **Excluded from training:**
  - no-result, D/L, reduced-overs and tied matches
  - super-over innings
  - the three demo matches
- **Legal balls drive the state:** wides and no-balls add runs but not a ball.
- **Win probability: two models.**
  - **Chase:** runs needed, balls left, wickets in hand and required rate.
  - **First innings:** score, legal balls, wickets and current run rate.
  
  Together they give `wpFirst`, the chance that the team batting first wins.
- **Split by match, never by ball** (`GroupShuffleSplit`, 80/20, 894 test matches). Balls from the same match are strongly correlated, so a ball-level split would leak the result into training.
- **Logistic regression vs gradient boosting, judged on calibration.** A win chance that says 70% should come true 70% of the time.

  | Model | Logistic: log loss / Brier | Boosted: log loss / Brier | Kept |
  | --- | --- | --- | --- |
  | Chase (innings 2) | 0.3757 / 0.1220 | 0.3729 / 0.1216 | boosted |
  | First innings | 0.6167 / 0.2142 | 0.6191 / 0.2138 | boosted |

  ![Reliability plot: predicted win chance against actual win rate on held-out matches](ml/reports/calibration.png)

- **Swing and chai risk come from simulation.** For every ball, 2,000 simulated futures are drawn from per-ball outcome rates (by phase and wickets lost), and each is scored with the win-probability model:
  - **swing:** the expected absolute change in win chance over the next 6 legal balls. This is the "about to turn" signal.
  - **chai risk:** the chance of a wicket, or a 10-point swing, within 12 legal balls. This powers "Can I step away for 2 overs?".
- **Drama levels** are the 70th, 85th and 95th percentiles of swing over 100 ordinary held-out matches (`public/data/thresholds.json`). "High drama" means wilder than 85% of an ordinary match.

## The proof

A human watched the highlights and wrote down the big moments of each match (`labels/<id>.json`, 15 in all). Both apps are scored against them by `npm run eval`, which gives the same numbers on every run. The normal app sends every wicket, fifty or hundred, the innings break and the result. Bata Dena uses the default request, "tell me when it matters".

- **In time:** a ping 1 to 12 legal balls before the moment, so you'd get there to watch it.
- **Late:** a ping at the moment or up to 6 balls after; it only tells you what you missed.
- **Missed:** no ping near it.

| Match | App | Pings sent | In time | Late | Missed | Pings with no big moment near |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| India v Pakistan, T20 World Cup 2022 (5 moments, tuning match) | Normal app | 19 | 3 | 2 | 0 | 11 |
|  | Bata Dena | 4 | 3 | 0 | 2 | 2 |
| Mumbai Indians v Chennai Super Kings, IPL 2019 final (4 moments) | Normal app | 18 | 2 | 2 | 0 | 12 |
|  | Bata Dena | 5 | 2 | 1 | 1 | 3 |
| India v South Africa, T20 World Cup 2024 final (6 moments) | Normal app | 19 | 5 | 1 | 0 | 5 |
|  | Bata Dena | 4 | 2 | 1 | 3 | 2 |
| **All matches** (15 moments) | Normal app | 56 | 10 | 5 | 0 | 28 |
|  | Bata Dena | 13 | 7 | 2 | 6 | 7 |
| **Untouched matches only** (10 moments) | Normal app | 37 | 7 | 3 | 0 | 17 |
|  | Bata Dena | 9 | 4 | 2 | 4 | 5 |

**Tuning.** The ping policy was tuned on India v Pakistan only: re-arm the drama alert once swing doubles, and a gap of 15 balls between pings. Both are recorded in `thresholds.json` and `eval.json`. The other two matches were scored once, untouched. Tuning lifted them from 1 to 4 moments in time.

**What it shows.** Bata Dena interrupts about 4 times less. On the untouched matches it warns you before more than half of the moments it catches; the normal app is late on 3 of the moments it catches.

**What it doesn't show.**
- 15 moments from one labeller across three famous close finishes is a small sample.
- On the 2024 final Bata Dena does worse (2 vs 5 in time), because most of its big moments were sudden wickets. A wicket alert catches those by definition, and swing can't predict them.
- The 12-ball window is a choice, and it makes some wicket alerts look "in time" only because a big moment followed.

## How it would run in production

- **Compute once per match, not per user.** A worker follows a live ball-by-ball feed (a licensed data provider) and, after each ball, computes the state, `wpFirst`, swing and chai risk once. That's the same Python models, served behind a small API or precomputed into lookup grids.
- **Rule checks per user are cheap.** Each user's rules are a few small JSON objects. `triggers.js` and `policy.js` are pure functions of (rules, this ball, the previous ball, per-user state), so a queue consumer can check millions of users per ball in milliseconds. The language model is not on this path.
- **Push service.** Delivered pings go to Web Push / Firebase Cloud Messaging / APNs, with urgency mapped to notification priority (wake-up uses a critical or time-sensitive channel).
- **Narration only when a ping fires.** It is cached per match state and request style, so many users who get the same ping share one model call. Fact-check and template fallback stay as they are.
- **Labels keep it honest.** Big moments are labelled for a sample of matches every week, and the proof table is a dashboard, so a change to the policy shows its effect before it ships.

## What's next

- **Football adapter.** The engine only needs a state, a win chance and a swing per event. A football feed (goals, cards, xG) can produce the same match file, and the triggers mostly carry over.
- **Live mode.** Swap the replay clock for the live feed described above, plus real push notifications.
- **Voice pings.** A short spoken catch-up ("Kohli's in, India need 37 off 15") for when you're driving or cooking.

## Run locally

Requirements: Node 20+, git, and the Vercel CLI (`npm i -g vercel`) for the API functions. Python 3.12 only if you want to rebuild the data.

```powershell
npm install
npm run dev
```

That serves the UI only at http://localhost:5173. Presets, the replay and the proof all work with no API key.

For custom requests and live narration, link a Vercel project and set `OPENAI_API_KEY` and `OPENAI_MODEL` in its Development environment. Then run:

```powershell
vercel link
vercel dev
```

It serves the UI and `/api` at http://localhost:3000.

Other commands:

```powershell
npm test                 # Vitest: engine, API handlers, eval
npm run eval             # proof table -> public/data/eval.json
npm run precache         # narrations for preset requests (needs the key in .env.local)
node scripts/parse-fixtures.js   # the 12 parse fixtures against the real model
```

### Rebuilding the data (offline ML)

```powershell
py -3.12 -m venv ml/.venv
ml\.venv\Scripts\python -m pip install -r ml/requirements.txt
ml\.venv\Scripts\python ml/01_download.py      # Cricsheet zips -> ml/data/raw (gitignored)
ml\.venv\Scripts\python ml/02_build_states.py  # ball-by-ball states -> ml/data/processed
ml\.venv\Scripts\python ml/03_train_wp.py      # win-probability models + calibration plot
ml\.venv\Scripts\python ml/04_simulate.py      # swing / chai risk thresholds
ml\.venv\Scripts\python ml/05_export.py        # public/data/matches/*.json
```

Secrets: `OPENAI_API_KEY` lives only in `.env.local` (gitignored) and Vercel's environment settings, never in a `VITE_` variable. After a build, `dist/` holds no key.
