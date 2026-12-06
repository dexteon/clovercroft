#!/usr/bin/env python3
"""Claude review of new autopilot levels: clue wording, tone and fun. Blocks the merge on a fail.

  python scripts/clue_review.py <levels.json> <feedback.md>

<levels.json> comes from src/levels/__tests__/dump.test.ts (CLOVER_DUMP=<file> npx vitest run ...).
Calls Sonnet through the DexStudio LiteLLM gateway with its own budgeted key (CLOVER_REVIEW_KEY,
process env or the Windows User env), so it spends the Claude API credit, never the Claude Code plan.
The levels are game data only; nothing personal is sent.

Exit codes: 0 every level passed, 1 a level failed (notes written to <feedback.md>),
2 the review could not run (no key, gateway down, unreadable answer).
"""
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

GATEWAY = os.environ.get("CLOVER_REVIEW_GATEWAY", "http://dexstudio:10100")
MODEL = os.environ.get("CLOVER_REVIEW_MODEL", "claude-sonnet-5-5")

RUBRIC = """You review new levels for Clovercroft, a cozy 3D island puzzle that coworkers play on their phones.
The player places tiles on a small grid so every villager's clue is true. Each clue has the player-facing
text and the exact rule the game checks. You also get the intended solution drawn as rows (row 0 is north;
type@N/E/S/W is where the tile's door faces; '*' marks a locked tile placed before play; '~' river; '^' hill).

Fail a level if ANY of these is true, and say exactly what to change:
1. Text and rule disagree. The text must state what the rule checks, no more and no less: same tiles or tile
   group, same direction, same count limits, "every" vs "some", diagonal or not. A player who trusts the text
   must never place a tile the rule rejects, or avoid one it allows.
2. A clue is unclear. It must read in one pass, name the tiles in words a player sees in the tile tray, and
   not need the rule to understand. Directions use sunrise/east and sunset/west consistently with the sky.
3. Tone. Warm, short, plain, like a friendly neighbor. Fail on AI-sounding writing: words such as delightful,
   nestled, cherish, tapestry, embark, whimsical, testament; stacked adjectives; rule-of-three filler; any em
   or en dash; exclamation marks on most clues. Fail on any real person's name or a brand.
4. Not fun. Fail when one clue alone forces almost the whole layout, when a clue never matters in the
   solution, when two clues say the same thing, or when the level is a near copy of another level in this
   batch. A good level needs the player to combine at least two clues.
5. The level name or world name is awkward, repeated, or does not fit a cozy island.

Be strict on 1 and 2, fair on 3 to 5. Do not invent problems to look thorough; pass a level that is fine.
Report with the report tool: one entry per level, problems empty on a pass."""


def gateway_key():
    k = os.environ.get("CLOVER_REVIEW_KEY", "")
    if not k and os.name == "nt":
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as h:
                k = winreg.QueryValueEx(h, "CLOVER_REVIEW_KEY")[0]
        except OSError:
            pass
    return k


VERDICT_TOOL = {"type": "function", "function": {
    "name": "report", "description": "Report a verdict for every level.",
    "parameters": {"type": "object", "required": ["levels"], "properties": {"levels": {"type": "array", "items": {
        "type": "object", "required": ["id", "verdict", "problems"], "properties": {
            "id": {"type": "integer"},
            "verdict": {"type": "string", "enum": ["pass", "fail"]},
            "problems": {"type": "array", "items": {"type": "object", "required": ["issue", "fix"], "properties": {
                "clue": {"type": ["integer", "null"], "description": "clue index from 0, or null for the whole level"},
                "issue": {"type": "string"}, "fix": {"type": "string"}}}}}}}}}}}


def ask(levels):
    """One forced tool call, so the verdict arrives as schema-checked arguments, not free text."""
    body = {
        "model": MODEL,
        "max_tokens": 4000,
        "temperature": 0,
        "cache": {"no-cache": True},
        "tools": [VERDICT_TOOL],
        "tool_choice": {"type": "function", "function": {"name": "report"}},
        "messages": [
            {"role": "system", "content": RUBRIC},
            {"role": "user", "content": json.dumps({"levels": levels}, indent=1)},
        ],
    }
    req = urllib.request.Request(GATEWAY + "/v1/chat/completions", data=json.dumps(body).encode(),
                                 headers={"Authorization": f"Bearer {gateway_key()}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        msg = json.loads(r.read().decode("utf-8"))["choices"][0]["message"]
    return json.loads(msg["tool_calls"][0]["function"]["arguments"])["levels"]


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src, fb = Path(sys.argv[1]), Path(sys.argv[2])
    levels = json.loads(src.read_text(encoding="utf-8"))["levels"]
    if not levels:
        print("review: no unshipped levels")
        return 0
    if not gateway_key():
        print("review: CLOVER_REVIEW_KEY not set")
        return 2
    try:
        verdicts = ask(levels)
    except (urllib.error.URLError, OSError, ValueError, KeyError, IndexError, TypeError) as e:
        print(f"review: could not run ({type(e).__name__}: {str(e)[:200]})")
        return 2
    by_id = {v.get("id"): v for v in verdicts if isinstance(v, dict)}
    failed = []
    for lv in levels:
        v = by_id.get(lv["id"])
        if v is None:
            failed.append((lv, [{"clue": None, "issue": "the reviewer gave no verdict for this level", "fix": "resubmit"}]))
        elif v.get("verdict") != "pass":
            failed.append((lv, v.get("problems") or [{"clue": None, "issue": "failed without notes", "fix": "rework"}]))
    for lv in levels:
        mark = "fail" if any(f[0] is lv for f in failed) else "pass"
        print(f"review: level {lv['id']} {lv['name']}: {mark}")
    if not failed:
        return 0
    out = ["## Clue review (a Claude reviewer read your levels; the merge waits for its pass)", ""]
    for lv, probs in failed:
        out.append(f"### Level {lv['id']} {lv['name']}")
        for p in probs:
            c = p.get("clue")
            where = f"clue {c} (\"{lv['clues'][c]['text']}\")" if isinstance(c, int) and 0 <= c < len(lv["clues"]) else "whole level"
            out.append(f"- {where}: {p.get('issue', '').strip()} Fix: {p.get('fix', '').strip()}")
        out.append("")
    fb.write_text("\n".join(out), encoding="utf-8")
    return 1


if __name__ == "__main__":
    sys.exit(main())
