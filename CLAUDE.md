# Bata Dena: project rules for the coding agent

## What we're building
A one-day web demo for a sports-fan product assignment. Most fans can't watch a whole match, and normal score apps alert on events (a wicket, a fifty), so they only tell you what you already missed. Bata Dena lets a fan say in plain words what they care about ("Kohli aaye toh bata dena", "wake me only if it gets close"). It replays a real cricket match and pings only when that happens or the game is about to turn, says why, and catches the fan up in 15 seconds. Two phones side by side compare a normal score app with Bata Dena, and a proof table measures both against human-labelled big moments.

## How we work
- Build ONE feature at a time (F0 to F10), in the order the human gives. Never start the next feature unprompted.
- Before coding a feature: a short plan (files, approach, open questions). If something is ambiguous, ask; otherwise proceed.
- After coding: run the feature's checks and show the output.
- Then explain what you built in at most 8 bullets: what each file does, the key decisions, and where to read to understand it. The human is a computer engineering student; explain the ML and design reasoning, not only the code.
- End with a suggested commit message: `feat(Fn): ...`.
- Keep it simple. No database, no auth, no Express server, no extra services. Ask before adding any dependency not listed below.
- When something fails, find the root cause before changing code.

## Language: JavaScript only
- No TypeScript anywhere: no `.ts`/`.tsx` files, no `tsconfig.json`, no `tsx` runner.
- React components are `.jsx`; everything else is `.js`.
- `package.json` has `"type": "module"`; all code uses ES modules (`import`/`export`).
- Engine files in `src/engine/` are plain JavaScript with no React and no Vite-only features (no `import.meta.env`, no `?raw` imports), so the browser, the Vercel functions and the Node scripts can all import them.
- Node scripts and API functions load JSON with `fs.readFile` + `JSON.parse`, not JSON import assertions.
- Type safety comes from two things: JSDoc typedefs in `src/engine/types.js` (editor hints) and runtime checks in `src/engine/validate.js` (real safety for anything coming from the model or from files).

## Stack
- Frontend: React + Vite + JavaScript (`.jsx`) + Tailwind; Recharts for the drama curve. Vitest for tests.
- Engine: plain JavaScript ES modules in `src/engine/`, shared by the UI, the API functions and the Node scripts.
- API: Vercel functions `api/parse.js` and `api/narrate.js` (plus `api/health.js`), each `export default async function handler(req, res)`. They are the only place the OpenAI key exists.
- AI: OpenAI Chat Completions with Structured Outputs (`response_format: json_schema`, strict). Model name from `process.env.OPENAI_MODEL`; never hardcode it. Key from `process.env.OPENAI_API_KEY`.
- ML: Python 3.12 in `ml/`, run offline on the laptop only: pandas, numpy, scikit-learn, matplotlib, pyarrow, requests, joblib.
- Data: static JSON in `public/data/`; user requests in browser localStorage.
- Scripts: plain Node (`node scripts/eval.js`) in `scripts/`.
- Hosting: Vercel, from a public GitHub repo.

## Secrets
- `OPENAI_API_KEY` lives only in `.env.local` (gitignored) and Vercel environment settings.
- Never use a `VITE_` variable for a secret; anything with that prefix ships to the browser.
- After any build, `dist/` must not contain `sk-`.

## Repo layout
```
CLAUDE.md  README.md  package.json ("type": "module")
api/                    parse.js  narrate.js  health.js
src/engine/             types.js schema.js validate.js replay.js triggers.js policy.js baseline.js facts.js factcheck.js
src/components/         .jsx files
src/App.jsx  src/main.jsx
public/data/matches/    index.json, <id>.json (exported by Python)
public/data/            thresholds.json, eval.json
public/data/cache/      saved narrations for preset requests
scripts/                eval.js precache.js parse-fixtures.js
labels/<id>.json        big moments written by the human from highlights; never generate or edit these
ml/                     requirements.txt, 01_download.py, 02_build_states.py, 03_train_wp.py, 04_simulate.py, 05_export.py
ml/data/raw/            gitignored
ml/data/processed/  ml/models/  ml/reports/
```

## Demo matches
| id | Match | Date | Simulated start (IST) |
| --- | --- | --- | --- |
| ind-pak-2022 | India v Pakistan, T20 World Cup, MCG | 2022-10-23 | 13:30 |
| mi-csk-2019-final | Mumbai Indians v Chennai Super Kings, IPL final | 2019-05-12 | 19:30 |
| ind-sa-2024-final | India v South Africa, T20 World Cup final | 2024-06-29 | 20:00 |

These three matches are excluded from all model training.

## Data contract: `public/data/matches/<id>.json`
Python writes it; the engine reads it. Nothing else is shared between the two halves.
```json
{
  "id": "ind-pak-2022",
  "title": "India v Pakistan, T20 World Cup 2022",
  "venue": "Melbourne Cricket Ground",
  "date": "2022-10-23",
  "startIST": "13:30",
  "battingFirst": "Pakistan",
  "chasing": "India",
  "squads": { "India": ["RG Sharma", "V Kohli"], "Pakistan": ["Babar Azam"] },
  "result": { "winner": "India", "margin": "4 wickets" },
  "balls": [
    {
      "i": 0, "innings": 1, "over": 0, "ballInOver": 1, "legal": true,
      "clock": "13:30",
      "batter": "...", "nonStriker": "...", "bowler": "...",
      "runs": 0, "extras": 0, "extraType": null,
      "wicket": null,
      "score": 0, "wickets": 0, "legalBalls": 1, "target": null,
      "batters": { "...": { "runs": 0, "balls": 1 } },
      "bowlers": { "...": { "balls": 1, "runs": 0, "wickets": 0 } },
      "wpFirst": 0.5,
      "swing": 0.02,
      "chaiRisk": 0.2
    }
  ]
}
```
- `wicket`: null or `{ "playerOut": string, "kind": string, "fielders": string[] }`.
- State fields (`score`, `wickets`, `legalBalls`, `batters`, `bowlers`, `wpFirst`) are AFTER the ball.
- `wpFirst`: win probability of the team batting first. `swing`: expected absolute change in `wpFirst` over the next 6 legal balls. `chaiRisk`: chance of a wicket or a `wpFirst` move of 0.10+ within the next 12 legal balls.
- `batters`: everyone who has batted this innings. `bowlers`: figures so far; overs left = 4 − balls/6.
- `clock`: simulated time, 4 minutes per over, 15-minute innings break.
- `thresholds.json`: p50, p70, p85, p95 of `swing` and `chaiRisk`, from 100 ordinary test matches.
- Labels file `labels/<id>.json`: `[{ "innings": 2, "at": "19.1", "what": "..." }]`, cricket notation ("19.1" = first ball of the 20th over).

## Rule shapes
`src/engine/schema.js` holds the strict JSON Schema for OpenAI; `src/engine/validate.js` checks the same shapes at runtime; `src/engine/types.js` documents them as JSDoc typedefs. One example per kind:
```js
// urgency is always one of: "glance" | "come_now" | "wake_up"

{ kind: "player", player: "V Kohli", event: "walks_in", runs: null, urgency: "come_now" }
// event: walks_in | reaches | dismissed | starts_bowling | takes_wicket (runs is set only for reaches)

{ kind: "match_state", team: "South Africa", conditions: [{ metric: "runs_needed", op: "lte", value: 19 }, { metric: "balls_left", op: "lte", value: 12 }], urgency: "come_now" }
// metric: runs_needed | balls_left | required_rate | wickets_lost | score | win_chance

{ kind: "drama", level: "high", side: null, direction: "any", urgency: "come_now" }
// level: medium | high | extreme; direction: any | trouble | comeback

{ kind: "phase", phase: "super_over", urgency: "wake_up" }
// phase: innings_break | last_over | super_over | result

{ kind: "every", event: "wicket", urgency: "glance" }
// event: wicket | boundary | milestone

// What /api/parse returns:
{ rules: [ /* rules like the above */ ], quiet: { until: "22:30", allowWakeUp: true }, echo: "Got it: ...", clarification: null }
```
Drama levels map to `thresholds.json`: medium = p70, high = p85, extreme = p95.

## Rules for AI calls
- The language model never decides WHEN to ping and never computes numbers. Deciding is plain code in `triggers.js` + `policy.js`.
- The model runs only when the fan types a request (`/api/parse`) and when a ping fires (`/api/narrate`).
- Structured Outputs in strict mode: every property required, `additionalProperties: false`, optional values as null, unions via `anyOf`.
- Always validate model output with `validate.js`. On failure, retry once with the error, then fall back (clarification for parse, template for narrate).
- The narrator only sees `facts.js` output: nothing after the current ball, so a ping can never spoil the result.
- Every number in generated text must appear in the facts (`factcheck.js`).
- Preset requests use stored rules and cached narrations, so the demo works with no API at all.
- Cap input at 300 characters and output tokens at 400; time out after 6 seconds and use the fallback.

## ML rules
- Legal balls drive the state: wides and no-balls add runs but not a ball; byes and leg-byes are legal balls.
- Training excludes no-result, D/L or reduced-overs and tied matches, super-over innings, and the 3 demo matches.
- Train/test split by match (GroupShuffleSplit), never by ball.
- Report log loss, Brier score and a reliability plot; prefer the better-calibrated model.
- Thresholds may only be tuned on ind-pak-2022; the other two matches are reported untouched.

## Definition of done (whole project)
- Public Vercel link works in an incognito window and on a phone.
- All three matches replay end to end with no console errors.
- The 12 parse fixtures behave as expected.
- `eval.json` holds the proof table and the UI shows it.
- README explains problem, architecture, model, proof, production design and how to run locally.
