# Bid Intake Agent (MIT 15.071 The AI Edge, Team Project 2)

**What it does.** Sales staff drop emails, handwritten memo scans, call notes and transcripts into a branch folder. The agent reads them, merges files about the same project, leaves out non-bids, grades each project A (highest risk) to D with our Project 1 model, and sends the files and graded list to head office. Every month, head office runs it across all 11 branches to see won and open bids against each branch's sales target.

All demo files, companies and people are **made up**. No real company data is in this repository.

**Contents:** [System architecture](#system-architecture) · [Setup](#setup) · [Usage](#usage) · [Changing the code](#changing-the-code) · [Demo data](#demo-data) · [Results and limits](#results-and-limits) · [Repository map](#repository-map)

## System architecture

![How the agent works](docs/agent_architecture.png)

The agent runs **weekly at each branch** (steps 1–4) and **monthly at head office** (steps 5–8). Claude does the reading and merging. Our fixed Project 1 model does the grading, so the AI never invents a risk grade. A person approves before anything is sent.

### Steps

| Step | Who decides | How |
|---|---|---|
| 1 Read | Claude | One call for all text files; scans sent as images in batches. Facts not in a file stay `null`. Prompt: `prompts/01_read.md` |
| 2 Merge | Claude | Groups files about the same project, fills gaps, settles conflicts (official notice wins), lists ignored files with a reason. Prompt: `prompts/02_merge.md` |
| 3 Grade | Fixed model | Project 1 model (logistic regression + random forest, 12 bid-time inputs) in `src/score.js`, parameters in `data/model_for_artifact.json`. Too few facts → "early lead", no grade |
| 4 Approve & send | Person | Picks email recipients; "Send to head office" copies files + a summary CSV to `HQ › Branch › YYYY-MM` |
| 5 Branch pipeline | Claude | One call per branch-month (4 branches in parallel), only files not read before. Known projects are passed in as memory. Won / Lost only from a stamped S-21 / S-22 form. Prompt: `prompts/03_branch_pipeline.md` |
| 6 Grade + total | Fixed model / calc | Same Project 1 model, so branch and head office see the same grades. Expected sales summed by fiscal year of completion |
| 7 Dashboard | Fixed calc | Expected sales vs each branch's target; map and bars |
| 8 Decide where to help | Person | Head office picks which branches get support |

### Components

```
 Google Drive (viewer's own connector)            Claude Artifact: app/bid-intake-agent.html
 ┌──────────────────────────────┐                ┌──────────────────────────────────────────┐
 │ Tokyo Branch Inbox (P2 demo) │──search/read──▶│ src/app.js   agent logic + UI            │
 │ HQ Branch Sales Folders      │◀─create/copy───│   ├─ Read / Merge / Pipeline ─▶ Claude   │
 │   › Branch › YYYY-MM         │                │   │     (prompts/*.md, JSON answers)     │
 └──────────────────────────────┘                │   ├─ Grade ─▶ src/score.js + model JSON  │
                                                 │   └─ Memory ─▶ shared artifact database  │
                                                 └──────────────────────────────────────────┘
```

| Component | File(s) | Role |
|---|---|---|
| Page and layout | `src/page.html` | HTML, CSS and slots for the embedded data |
| Agent logic | `src/app.js` | Lists and reads Drive files, sends them to Claude with the prompts, merges results, renders the intake list, pipeline and dashboard |
| Scorer | `src/score.js`, `data/model_for_artifact.json` | Project 1 risk model: logistic regression + random forest, calibrated and cut into grades A–D |
| Prompts | `prompts/01_read.md`, `02_merge.md`, `03_branch_pipeline.md` | The exact instructions sent to Claude |
| Prepared answers | `data/prepared_*.json` | Saved results so the demo can be replayed without Claude or Drive |
| Map and defaults | `data/japan_dot_map.json`, `data/typical_project.json` | Dot map of Japan; stand-in values for missing facts |
| Build | `build.py` | Inlines everything above plus `demo_data/` into the single app file |

### Runtime

The app is one self-contained HTML page that runs as a **Claude Artifact** on claude.ai. It uses these artifact runtime capabilities:

| Capability | Used for |
|---|---|
| `window.claude.use("sample")` | Claude calls with JSON output and image input (Read, Merge, Branch pipeline) |
| `use("mcp")` | The viewer's own Google Drive connector: `search_files`, `read_file_content`, `download_file_content`, `get_file_metadata`, `create_file`, `copy_file`, `trash_file` |
| `use("db")` | Shared pipeline memory (files already read, known projects) and the email recipient list |
| `use("user")` | Who is viewing the page |
| `use("downloads")` | Saving the graded list as CSV |

## Setup

**➡ Full step-by-step guide for new users: [SETUP.md](SETUP.md).** It covers a quick look with no accounts (2 minutes), publishing your own live copy, using a shared link, and troubleshooting.

In short:

**You need:**
- A claude.ai account that can publish and open Artifacts
- The Google Drive connector, connected in claude.ai **Settings → Connectors** (only for live runs)
- Python 3 (standard library only), and only if you change the code

**Steps:**
1. Publish `app/bid-intake-agent.html` as a Claude Artifact and declare the capabilities in `app/capabilities.json` (listed under [Runtime](#runtime)). For example, ask Claude Code to do both.
2. Open the artifact and allow it to use Google Drive when asked.
3. Press **Set up demo data in my Google Drive**. This copies `demo_data/` into your Drive (optionally into a folder you paste a link to). It is safe to run again: files already there are skipped. It takes about 3–6 minutes.

No Claude or Drive access? Serve the app locally (`python3 -m http.server 8765 --directory app`), open http://localhost:8765/bid-intake-agent.html and press **Show prepared result** on either tab. It replays the saved answers in `data/prepared_*.json`.

## Usage

### Bid intake (branch, weekly)

1. Open the **Bid intake** tab. The branch is Tokyo and the dates are the demo week, Nov 22–28, 2026.
2. Optional: press **Check folder** to see the files first. Click a file to preview it.
3. Press **Run agent**. The agent reads the 10 files, merges them into projects, ignores non-bids (with a reason), and grades each project A–D.
4. Review the list. A and B bids go to a person first. Projects with too few facts appear as early leads with no grade.
5. Tick the recipients and press **Approve and prepare email**, or **Save list as CSV**. Nothing is sent until you approve.
6. Press **Send to head office**. The files and the graded list are copied to `HQ Branch Sales Folders (P2 demo) › 04 Tokyo Branch › 2026-11`.

### Branch pipeline (head office, monthly)

1. Open the **Branch pipeline** tab and press **Run agent**.
2. Set-up saved September to week 3 of November as already read (the earlier monthly runs), so this run reads only the files Tokyo just sent.
3. The dashboard shows, for each branch: won so far, open bids by grade (D to A), and the fiscal-year target. The map rings show the share of the target already won.

![Branch pipeline run: share of each branch's target already won](docs/branch_pipeline_screenshot.png)

### Other controls

- **Fast mode** (header switch, on by default) uses the quicker Claude tier and reads files in parallel, so each live run takes about 20 seconds. Turn it off for the most careful reading.
- **Reset demo** returns Drive and the saved pipeline to the state right after set-up, so you can run the demo again.
- **Email recipients** can be added, changed or removed at the bottom of the Bid intake tab.

## Changing the code

Edit `src/`, `data/` or `prompts/`, then rebuild the single app file:

```bash
python build.py
```

This writes `app/bid-intake-agent.html`. Publish it again as an artifact to see the change. The prompts in `prompts/` are the reference copy. The text Claude receives is in `src/app.js`, so change both.

## Demo data

`demo_data/` holds 401 made-up files:

- `HQ Branch Sales Folders (P2 demo)/`: 11 branches × Sep–Nov 2026; emails, call notes, site-visit and meeting notes, tender notices, stamped award / lost-bid scans, backlog reports, and `Sales targets FY2027-FY2029.csv`.
- `Tokyo Branch Inbox (P2 demo)/`: 10 files for the week of Nov 22, 2026, including a Japanese transcript, a handwritten scan and a party notice (not a bid).

## Results and limits

- Tokyo run: 10 files → 7 projects (2 merges, 1 file ignored, 1 conflict settled, 3 early leads). Pipeline: 401 files → 158 projects.
- Project 1 model on unseen FY2023–25 projects: grades A+B = 32% of bids hold 70% of loss projects (simple rule: 45%).
- Limits: made-up data; a misread scan gives a wrong fact; the model learned only from projects the company won; no login (in real use only HQ would run the pipeline).

## Repository map

| Path | Content |
|---|---|
| `app/bid-intake-agent.html` | The complete app (one file) |
| `app/capabilities.json` | What the published artifact may use (Claude, Google Drive, shared storage) |
| `SETUP.md` | Step-by-step setup guide |
| `src/app.js`, `src/score.js`, `src/page.html` | Agent logic, Project 1 scorer, page layout |
| `prompts/` | The three Claude prompts, word for word |
| `data/` | Model parameters, prepared demo answers, map, typical project |
| `demo_data/` | The 401 made-up files the demo uses |
| `docs/` | Architecture diagram and dashboard screenshot |
| `build.py` | Rebuilds the app from `src/`, `data/`, `demo_data/` |

## Team

Dolgorjav Jigmedsenge · Saniya Mussina · Tomoya Kotake · Yoonchan Park

## License

[MIT](LICENSE)
