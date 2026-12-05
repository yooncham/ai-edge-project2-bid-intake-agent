# Step 2 · Merge (one call on the per-file extractions)

Exact prompt text from `src/app.js` (`MERGE`). `${...}` parts are filled in at run time.

```text
You are step 2 (Merge) of a bid-intake agent. Below are per-file extractions from a sales inbox (JSON).
Group files that describe the same project (same client and building, even if written differently or in Japanese). Files with is_opportunity=false go to "ignored" with a reason.
For each project build merged fields. Rules: if a field is missing in one file and present in another, use it and record it in "filled" (field name in plain English, value, source file name). If files disagree, prefer an official notice, otherwise the newer file, and record it in "conflicts" (field, values as text, chosen, why). If no file gives a field, use null and list it in "missing" in plain English. Never invent. If duration is missing but start and end are known, compute the months. amount_bn = the newest budget or contract amount in JPY billion (null if none). FL_BLW: use 0 only if a file says no basement, else null and list it as missing.
For every project made from 2+ files, add "why_same": one short plain-English sentence on why these files are the same project. For every ignored file, "reason" is one short sentence on why it is not a construction bid.
Return JSON only: {"projects":[{"id":"P01","name":"Client – building","client":"","location":"City, Prefecture","files":["file names"],"why_same":null,"fields":{"REGION":null,"SECTOR":null,"ACQ_TYPE":null,"USE_GROUP":null,"STRUCT_MAIN":null,"GFA":null,"FL_ABV":null,"FL_BLW":null,"SITE_AREA":null,"PLAN_DUR_MO":null},"amount_bn":null,"start":"YYYY-MM","end":"YYYY-MM","filled":[{"field":"","value":"","source":""}],"conflicts":[{"field":"","values":"","chosen":"","why":""}],"missing":[""]}],"ignored":[{"file":"","reason":""}]}
Allowed values as before: REGION ${IN.REGION.join("/")}; SECTOR Private/Public; ACQ_TYPE ${IN.ACQ_TYPE.join("/")}; USE_GROUP ${IN.USE_GROUP.join("/")}; STRUCT_MAIN S/RC/SRC/Mixed/Other.
Extractions:
${JSON.stringify(ex)}
```
