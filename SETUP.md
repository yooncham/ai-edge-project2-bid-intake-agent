# Setup guide

This guide is for anyone who wants to try the Bid Intake Agent. Pick the option that fits you.

| Option | What you see | You need | Time |
|---|---|---|---|
| [A. Quick look](#a-quick-look-no-accounts-needed) | The full demo, replayed from saved results | A web browser and Python 3 | 2 minutes |
| [B. Your own live copy](#b-your-own-live-copy) | The agent reading files live in your Google Drive | A claude.ai account and Google Drive | About 15 minutes |
| [C. A shared link from the team](#c-a-shared-link-from-the-team) | The same as B, on a copy someone else published | A claude.ai account and Google Drive | About 10 minutes |

All demo files, companies and people are made up.

---

## A. Quick look (no accounts needed)

The app has the results of a real run saved inside it, so you can see every screen without Claude or Google Drive.

1. Download the repository: on GitHub press **Code → Download ZIP** and unzip it, or run:

   ```bash
   git clone https://github.com/yooncham/ai-edge-project2-bid-intake-agent.git
   ```

2. Serve the app folder on your computer:

   ```bash
   cd ai-edge-project2-bid-intake-agent
   python3 -m http.server 8765 --directory app
   ```

3. Open http://localhost:8765/bid-intake-agent.html in your browser.
4. On the **Bid intake** tab, press **Show prepared result**. You see the Tokyo inbox run: 10 files become 7 graded projects.
5. On the **Branch pipeline** tab, press **Show prepared result**. You see 401 files from 11 branches become the head-office dashboard.

The page says "live runs need Claude, which this view cannot reach". That is expected here. **Run agent**, Google Drive and the recipient list work only inside claude.ai (options B and C).

Press `Ctrl+C` in the terminal to stop the server.

---

## B. Your own live copy

### What you need

- A **claude.ai account** that can publish and open Artifacts.
- **Google Drive**, connected to claude.ai: open claude.ai **Settings → Connectors** and connect Google Drive. The app reads and writes files with your own Drive access. It never sees your password or token.
- **Claude Code** with the claude.ai Artifacts connector, to publish the file (step 2). If you use another way to publish Artifacts, give it the same file and the same capabilities.

### Steps

1. **Get the code.** Clone or download the repository, as in option A, step 1.

2. **Publish the app as an Artifact.** Open Claude Code in the repository folder and ask:

   > Publish `app/bid-intake-agent.html` as an artifact titled "Bid Intake Agent", then declare the capabilities in `app/capabilities.json`.

   Claude gives you a claude.ai link. The artifact is private to you until you share it.

   `app/capabilities.json` lists what the page may use. You can check it before publishing:

   | Capability | Why the app needs it |
   |---|---|
   | `sample` (with images) | Asks Claude to read the files, including scans, and merge them into projects |
   | `mcp` → Google Drive | Lists, reads and copies files in your Drive; creates the demo folders; removes extra files on Reset demo |
   | `db` | Saves the branch pipeline and the email recipient list, shared by everyone who opens this artifact |
   | `user` | Remembers each viewer's own folder choice |
   | `downloads` | Saves the graded list as a CSV file |

3. **Open the link** in claude.ai. The first time the page uses Claude or Google Drive, claude.ai asks for your OK. Choose **Allow**.

4. **Create the demo data in your Drive.** Press **Set up demo data in my Google Drive**.
   - Leave the folder box empty to put the folders in **My Drive**, or paste a Drive folder link to put them there.
   - **Create the demo folders** copies the 401 demo files into two new folders: `HQ Branch Sales Folders (P2 demo)` and `Tokyo Branch Inbox (P2 demo)`. It takes about 3–6 minutes.
   - If it stops, press the button again. Files already copied are skipped.
   - When it finishes, both tabs use your new folders. The branch pipeline starts with September to week 3 of November already read, as if the earlier monthly runs had happened.

5. **Add email recipients.** A new copy starts with an empty list. At the bottom of the **Bid intake** tab, under **Email recipients**, add a name, an email address and a role for each person.

6. **Run the demo.** Follow [Usage in the README](README.md#usage): Bid intake → Run agent → approve → Send to head office, then Branch pipeline → Run agent.

7. **Run it again later.** Press **Reset demo**. It removes the files added since set-up, restores missing demo files, and puts the pipeline back to week 3 of November.

### Good to know

- **Nothing is emailed automatically.** **Approve and prepare email** writes a draft. You send it yourself from your email app, or copy the text.
- **What changes in your Drive:** set-up creates the two demo folders. **Send to head office** copies files into `HQ Branch Sales Folders (P2 demo) › 04 Tokyo Branch › YYYY-MM`. **Reset demo** moves files added after set-up to the Drive trash. The app touches nothing outside the demo folders unless you point it at another folder.
- **What Claude sees:** only the files in the folder and date range you run the agent on.
- **Fast mode** (header switch) is on by default: about 20 seconds per run. Turn it off for slower, more careful reading.

---

## C. A shared link from the team

If someone shares their published copy with you:

1. Connect **Google Drive** in claude.ai **Settings → Connectors**.
2. Open the link and choose **Allow** when asked.
3. Press **Set up demo data in my Google Drive** to make your own copy of the demo folders. The app then uses your folders.
4. Follow [Usage in the README](README.md#usage).

On a shared link, **everyone shares the same pipeline and recipient list**. If one person presses **Reset demo** or runs the pipeline, everyone sees the change. For a demo of your own, use option B.

---

## Troubleshooting

| Message or problem | What to do |
|---|---|
| "live runs need Claude, which this view cannot reach" | You opened the file outside claude.ai. Use **Show prepared result**, or publish it (option B). |
| "Google Drive is not connected for you" | Connect it in claude.ai **Settings → Connectors**, then try again. |
| "Your Google Drive connection expired" | Reconnect Google Drive in **Settings → Connectors**. |
| "This page needs your OK to use Google Drive" | Press the button again and choose **Allow**. |
| "You have more than one Google Drive connection" | Pick one when Claude asks, then try again. |
| "Your organization blocks Google Drive here" | Your claude.ai admin has turned this off. Use option A. |
| "Google Drive answered with an error. You may not have access to the shared folder" | The page is pointing at a folder you can't open. Run **Set up demo data in my Google Drive** to use your own folders. |
| Set-up stopped partway | Press the button again. Finished steps are skipped. |
| "Could not save (view-only access?)" when adding a recipient | You can view but not edit this artifact. Ask its owner for edit access, or publish your own copy (option B). |
| "Claude's answer could not be read. Run again." | Press **Run agent** again. |
| "Claude is busy or your usage limit is reached" | Wait a while, then run again. |

---

## Changing the code

You need Python 3, with no extra packages.

1. Edit files in `src/`, `data/` or `prompts/`. The prompts Claude actually receives are in `src/app.js`, so if you change a file in `prompts/`, change the same text in `src/app.js`.
2. Rebuild the single app file:

   ```bash
   python3 build.py
   ```

3. Check it locally (option A), then publish it again to the same artifact (option B, step 2: ask Claude to republish to your existing link).
