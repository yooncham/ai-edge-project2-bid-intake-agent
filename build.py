"""Rebuild app/bid-intake-agent.html (one self-contained page) from src/, data/ and demo_data/.

    python build.py            # writes app/bid-intake-agent.html
"""
import base64, json, os, pathlib

ROOT = pathlib.Path(__file__).parent
DEMO = ROOT / "demo_data"
HQ, INBOX = "HQ Branch Sales Folders (P2 demo)", "Tokyo Branch Inbox (P2 demo)"
MIME = {".eml": "message/rfc822", ".txt": "text/plain", ".csv": "text/csv", ".jpg": "image/jpeg", ".png": "image/png"}

def js(obj):  # JSON that is safe inside <script>
    return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")

def data(name):
    return json.loads((ROOT / "data" / name).read_text(encoding="utf-8"))

def demo_tree():
    files = []
    for top, key in ((HQ, "HQ"), (INBOX, "INBOX")):
        for p in sorted((DEMO / top).rglob("*")):
            if not p.is_file():
                continue
            f = {"p": key + "/" + p.relative_to(DEMO / top).as_posix(), "m": MIME[p.suffix.lower()]}
            if f["m"].startswith("image/"):
                f["b"] = base64.b64encode(p.read_bytes()).decode()
            else:
                f["t"] = p.read_text(encoding="utf-8")
            files.append(f)
    return {"hq": HQ, "inbox": INBOX, "files": files}

page = (ROOT / "src" / "page.html").read_text(encoding="utf-8")
parts = {
    "modelData": js(data("model_for_artifact.json")),
    "inboxData": js([]),  # the built-in copy now comes from demo_data/ (Tokyo inbox)
    "preparedData": js(data("prepared_intake_result.json")),
    "typicalData": js(data("typical_project.json")),
    "pipeData": js(data("prepared_pipeline_result.json")),
    "japanData": js(data("japan_dot_map.json")),
    "demoTree": js(demo_tree()),
    "SCORE": (ROOT / "src" / "score.js").read_text(encoding="utf-8"),
    "APP": (ROOT / "src" / "app.js").read_text(encoding="utf-8"),
}
for k, v in parts.items():
    page = page.replace(f"__{k}__", v, 1)
out = ROOT / "app" / "bid-intake-agent.html"
out.write_text(page, encoding="utf-8")
print("built", out, f"{len(page)/1e6:.1f} MB")
