# Bid Intake Agent (MIT 15.071 The AI Edge, Team Project 2)

**What it does.** Sales staff drop emails, handwritten memo scans, call notes and transcripts into a branch folder. The agent reads them, merges files about the same project, leaves out non-bids, grades each project A (highest risk) to D with our Project 1 model, and sends the files and graded list to head office. Every month, head office runs it across all 11 branches to see won and open bids against each branch's sales target.

All demo files, companies and people are **made up**. No real company data is in this repository.

![How the agent works](docs/agent_architecture.png)

## How it works

| Step | Who decides | How |
|---|---|---|
| 1 Read | Claude | One call for all text files; scans sent as images in batches. Facts not in a file stay `null`. Prompt: `prompts/01_read.md` |
| 2 Merge | Claude | Groups files about the same project, fills gaps, settles conflicts (official notice wins), lists ignored files with a reason. Prompt: `prompts/02_merge.md` |
| 3 Grade | Fixed model | Project 1 model (logistic regression + random forest, 12 bid-time inputs) in `src/score.js`, parameters in `data/model_for_artifact.json`. Too few facts → "early lead", no grade |
| 4 Approve & send | Person | Picks email recipients; "Send to head office" copies files + a summary CSV to `HQ › Branch › YYYY-MM` |
| 5 Branch pipeline | Claude | One call per branch-month (4 branches in parallel), only files not read before. Known projects are passed in as memory. Won / Lost only from a stamped S-21 / S-22 form. Prompt: `prompts/03_branch_pipeline.md` |
| 6 Dashboard | Fixed calc | Expected sales by fiscal year of completion vs target; map and bars |

**Runtime.** The app is one HTML page that runs as a **Claude Artifact** (claude.ai). It uses the artifact runtime: `window.claude.use("sample")` (Claude calls, JSON output, image input), `use("mcp")` (the viewer's own Google Drive connector: search, read, download, create, copy, trash), `use("db")` (shared pipeline memory and recipients), `use("user")`, `use("downloads")`.

## Setup and usage

1. Publish `app/bid-intake-agent.html` as a Claude Artifact with the capabilities above, or open our shared link.
2. Connect Google Drive. Press **Set up demo data in my Google Drive**. This copies `demo_data/` into your Drive (idempotent).
3. **Bid intake** tab → Run agent (Tokyo inbox, Nov 22–28) → approve recipients → Send to head office.
4. **Branch pipeline** tab → Run agent. Set-up saves September to week 3 of November as already read (the earlier monthly runs), so this run reads only the files Tokyo just sent.
5. **Reset demo** returns Drive and the saved pipeline to the state right after set-up.

**Fast mode** (header switch, on by default) uses the quicker Claude tier and reads files in parallel, so each live run takes about 20 seconds. Turn it off for the most careful reading.

No Claude or Drive access? **Show prepared result** replays the saved answers in `data/prepared_*.json`.

To change the code: edit `src/` or `data/`, then `python build.py` to rebuild `app/bid-intake-agent.html`.

## Demo data (`demo_data/`, 401 files)

- `HQ Branch Sales Folders (P2 demo)/`: 11 branches × Sep–Nov 2026; emails, call notes, site-visit and meeting notes, tender notices, stamped award / lost-bid scans, backlog reports, and `Sales targets FY2027-FY2029.csv`.
- `Tokyo Branch Inbox (P2 demo)/`: 10 files for the week of Nov 22, 2026, including a Japanese transcript, a handwritten scan and a party notice (not a bid).

![Branch pipeline run: share of each branch's target already won](docs/branch_pipeline_screenshot.png)

## Results and limits

- Tokyo run: 10 files → 7 projects (2 merges, 1 file ignored, 1 conflict settled, 3 early leads). Pipeline: 401 files → 158 projects.
- Project 1 model on unseen FY2023–25 projects: grades A+B = 32% of bids hold 70% of loss projects (simple rule: 45%).
- Limits: made-up data; a misread scan gives a wrong fact; the model learned only from projects the company won; no login (in real use only HQ would run the pipeline).

## Repository map

| Path | Content |
|---|---|
| `app/bid-intake-agent.html` | The complete app (one file) |
| `src/app.js`, `src/score.js`, `src/page.html` | Agent logic, Project 1 scorer, page layout |
| `prompts/` | The three Claude prompts, word for word |
| `data/` | Model parameters, prepared demo answers, map, typical project |
| `demo_data/` | The 401 made-up files the demo uses |
| `build.py` | Rebuilds the app from `src/`, `data/`, `demo_data/` |

Team: Dolgorjav Jigmedsenge · Saniya Mussina · Tomoya Kotake · Yoonchan Park

## License

[MIT](LICENSE)
