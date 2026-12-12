"""
Generate spoken dialog lines for KERNEL with free Microsoft Edge neural voices.

    pip install edge-tts
    python tools/make_voices.py           # only new or changed lines
    python tools/make_voices.py --force   # everything again

Reads src/i18n/en.ts and pl.ts, writes public/voice/<lang>/<key>.mp3 and
public/voice/manifest.json (the game only plays lines listed there).
"""
import asyncio
import hashlib
import json
import re
import sys
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "voice"

# Voice for each speaker: (voice name, rate, pitch).
VOICES = {
    "en": {
        "mol": ("en-GB-RyanNeural", "-8%", "-12Hz"),
        "pix": ("en-US-ChristopherNeural", "+4%", "+28Hz"),
        "warden": ("en-US-GuyNeural", "-18%", "-25Hz"),
        "system": ("en-GB-SoniaNeural", "-4%", "+0Hz"),
        "printer": ("en-US-JennyNeural", "+12%", "-6Hz"),
        "calc": ("en-US-EricNeural", "+18%", "+40Hz"),
    },
    "pl": {
        "mol": ("pl-PL-MarekNeural", "-8%", "-12Hz"),
        "pix": ("pl-PL-MarekNeural", "+4%", "+32Hz"),
        "warden": ("pl-PL-MarekNeural", "-20%", "-28Hz"),
        "system": ("pl-PL-ZofiaNeural", "-4%", "+0Hz"),
        "printer": ("pl-PL-ZofiaNeural", "+12%", "-14Hz"),
        "calc": ("pl-PL-MarekNeural", "+18%", "+45Hz"),
    },
}

PIX_KEYS = {
    "mol.i2", "mol.i4", "edge.notePix", "pix.wardenThink", "container.pix", "endScene.pix",
    "mol.cats3", "printer.p2", "printer.pixMap", "secret.notePix", "chest.pix", "world.officePix",
    "file.pix", "file.fixedPix",
}
SYSTEM_PREFIXES = ("edge.", "world.", "panel.", "container.", "secret.", "chest.", "file.")
UI_KEYS = {"chest.title", "chest.prompt", "chest.wrong", "calc.binTitle", "calc.hexTitle", "file.qFix"}
SYSTEM_KEYS = {"warden.off", "warden.ready", "warden.done"}


def speaker(key: str) -> str | None:
    """Who says this line, or None if it is not a spoken dialog line."""
    if key in PIX_KEYS:
        return "pix"
    if key in UI_KEYS or key.startswith("calc.q"):
        return None
    if key == "printer.map":
        return "system"
    if key.startswith("printer."):
        return "printer"
    if key.startswith("calc."):
        return "calc"
    if key.startswith("mol.q") or key in ("panel.notYet",):
        return None  # answer buttons and UI notes are not read aloud
    if key.startswith("warden.") and key not in SYSTEM_KEYS:
        return "warden"
    if key in SYSTEM_KEYS or key.startswith(SYSTEM_PREFIXES):
        return "system"
    if key.startswith(("mol.", "hint.", "end.")) or key == "endScene.mol":
        return "mol"
    return None


def read_strings(path: Path) -> dict[str, str]:
    text = path.read_text(encoding="utf-8")
    out = {}
    # Values are written in single or double quotes.
    for m in re.finditer(r"""^\s*'([^']+)':\s*(['"])((?:(?!\2)[^\\]|\\.)*)\2,""", text, re.M):
        out[m.group(1)] = re.sub(r"\\(.)", r"\1", m.group(3))
    return out


def jobs_for(lang: str) -> list[tuple[str, str, str]]:
    """(file key, speaker, text) for every spoken line. Lines with {d} get one file per digit."""
    strings = read_strings(ROOT / "src" / "i18n" / f"{lang}.ts")
    jobs = []
    for key, text in strings.items():
        sp = speaker(key)
        if not sp:
            continue
        if "{d}" in text:
            for d in range(6):
                jobs.append((f"{key}_{d}", sp, text.replace("{d}", str(d))))
        elif "{" not in text:
            jobs.append((key, sp, text))
    return jobs


async def main() -> None:
    force = "--force" in sys.argv
    manifest_path = OUT / "manifest.json"
    old = json.loads(manifest_path.read_text("utf-8")) if manifest_path.exists() else {}
    manifest: dict[str, dict[str, str]] = {}
    for lang, voices in VOICES.items():
        (OUT / lang).mkdir(parents=True, exist_ok=True)
        manifest[lang] = {}
        jobs = jobs_for(lang)
        for n, (key, sp, text) in enumerate(jobs, 1):
            voice, rate, pitch = voices[sp]
            digest = hashlib.sha1(f"{voice}|{rate}|{pitch}|{text}".encode()).hexdigest()[:10]
            target = OUT / lang / f"{key}.mp3"
            if not force and target.exists() and old.get(lang, {}).get(key) == digest:
                manifest[lang][key] = digest
                continue
            # Ellipses read better as pauses.
            spoken = text.replace("...", "… ").replace("„", "").replace("”", "").replace("“", "").replace('"', "")
            print(f"[{lang} {n}/{len(jobs)}] {key} ({sp})")
            for attempt in range(3):
                try:
                    await edge_tts.Communicate(spoken, voice, rate=rate, pitch=pitch).save(str(target))
                    break
                except Exception as e:  # network hiccup: try again
                    print("   retry:", e)
                    await asyncio.sleep(2)
            else:
                continue
            manifest[lang][key] = digest
    manifest_path.write_text(json.dumps(manifest, indent=1), "utf-8")
    print("Done:", {k: len(v) for k, v in manifest.items()}, "lines")


if __name__ == "__main__":
    asyncio.run(main())
