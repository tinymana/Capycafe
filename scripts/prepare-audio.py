#!/usr/bin/env python3
"""Turn the supplied ElevenLabs sound effects and Suno songs into game audio.

    python3 scripts/prepare-audio.py <folder with the downloaded .mp3 files>

Needs ffmpeg. Writes public/sfx/*.mp3, public/music/*.mp3 and src/sfx-list.ts.
Files are matched by the start of the name ElevenLabs/Suno gave them; every take of a
sound is kept and the game picks one at random each time it plays.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else "/mnt/user-data/uploads")
SFX_OUT = Path("public/sfx")
MUSIC_OUT = Path("public/music")
SFX_OUT.mkdir(parents=True, exist_ok=True)
MUSIC_OUT.mkdir(parents=True, exist_ok=True)

# name in game: (file-name prefix, longest length kept in seconds)
SFX = {
    "tap": ("Soft_bubbly_pop", 0.5),
    "fruit_drop": ("Juicy_piece_of_fruit", 0.8),
    "ice_drop": ("Two_ice_cubes_clinki", 0.8),
    "fruit_remove": ("Quick_cartoon_pluck", 0.6),
    "blend": ("Countertop_smoothie", 1.7),
    "drink_ready": ("Cheerful_sparkle_chi", 1.4),
    "customer_arrive": ("Small_shell_wind_chi", 1.8),
    "greet": ("Friendly_two-note_uk", 1.0),
    "tip_coins": ("Handful_of_small_gol", 1.5),
    "oops": ("Gentle_friendly_boop", 0.9),
    "bell": ("Small_brass_service", 1.2),
    "partner_join": ("Happy_door_chime_wit", 1.6),
    "pause": ("Soft_descending_two-", 1.2),
    "shift_complete": ("Short_celebratory_fa", 3.5),
    "buy": ("Cash_register_cha-ch", 1.6),
    "equip": ("Soft_wooden_thunk_wi", 0.8),
}
AMBIENCE = ("Tropical_beach_cafe", 3)  # which take to use as the beach loop

MUSIC = {
    "theme": "Capy_Caf",
    "shift": "Tropical_Cafe_Groove",
    "decorate": "Lazy_Afternoon",
    "lobby": "Patiently_Plucking",
}


def run(args):
    return subprocess.run(args, check=True, capture_output=True, text=True)


def peak_db(path):
    out = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    m = re.search(r"max_volume: (-?[\d.]+) dB", out)
    return float(m.group(1)) if m else 0.0


def takes(prefix):
    """{take number: file}, ignoring browser duplicates like '..._1.mp3'."""
    found = {}
    for f in sorted(SRC.glob("*.mp3")):
        name = f.name.split("-", 1)[1] if "-" in f.name else f.name
        if not name.startswith(prefix):
            continue
        m = re.search(r"_(\d)-\d+(_\d)?\.mp3$", f.name)
        n = int(m.group(1)) if m else 1
        found.setdefault(n, f)
    return dict(sorted(found.items()))


sfx_counts = {}
for name, (prefix, longest) in SFX.items():
    for old in SFX_OUT.glob(f"{name}-*.mp3"):
        old.unlink()
    files = takes(prefix)
    if not files:
        print(f"!! no takes for {name}")
        continue
    for i, (_, f) in enumerate(files.items(), start=1):
        gain = -1.0 - peak_db(f)  # level every take to the same peak
        fade_at = max(0.05, longest - 0.12)
        af = (
            "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.01,"
            "areverse,silenceremove=start_periods=1:start_threshold=-55dB:start_silence=0.05,areverse,"
            f"atrim=0:{longest},afade=t=out:st={fade_at}:d=0.12,volume={gain:.1f}dB"
        )
        out = SFX_OUT / f"{name}-{i}.mp3"
        run(["ffmpeg", "-y", "-v", "error", "-i", str(f), "-map", "0:a", "-map_metadata", "-1", "-af", af,
             "-ac", "1", "-ar", "44100", "-b:a", "96k", str(out)])
    sfx_counts[name] = len(files)
    print(f"{name}: {len(files)} takes")

def tail_silence_start(path, threshold="-50dB"):
    """Time where the final stretch of silence begins (or the full length if none)."""
    err = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-map", "0:a", "-af",
                          f"silencedetect=n={threshold}:d=0.3", "-f", "null", "-"], capture_output=True, text=True).stderr
    dur = float(re.search(r"Duration: (\d+):(\d+):([\d.]+)", err).expand(r"\1 \2 \3").split()[2]) + \
        60 * float(re.search(r"Duration: (\d+):(\d+)", err).group(2))
    starts = re.findall(r"silence_start: ([\d.]+)", err)
    ends = re.findall(r"silence_end: ([\d.]+)", err)
    if starts and len(starts) > len(ends):  # silence runs to the end
        return float(starts[-1])
    if starts and ends and abs(float(ends[-1]) - dur) < 0.1:
        return float(starts[-1])
    return dur


# Beach ambience: one take made into a seamless loop by cross-fading its end into its start.
amb = takes(AMBIENCE[0])
if amb:
    f = amb.get(AMBIENCE[1]) or next(iter(amb.values()))
    tmp = Path("/tmp/capy-amb")
    tmp.mkdir(exist_ok=True)
    run(["ffmpeg", "-y", "-v", "error", "-i", str(f), "-map", "0:a", "-t", "2", "-ac", "1", "-ar", "44100", str(tmp / "head.wav")])
    run(["ffmpeg", "-y", "-v", "error", "-ss", "2", "-i", str(f), "-map", "0:a", "-t", "27.5", "-ac", "1", "-ar", "44100", str(tmp / "body.wav")])
    run(["ffmpeg", "-y", "-v", "error", "-i", str(tmp / "body.wav"), "-i", str(tmp / "head.wav"), "-filter_complex",
         "[0:a][1:a]acrossfade=d=2:c1=tri:c2=tri,loudnorm=I=-24:TP=-3[out]", "-map", "[out]",
         "-ar", "44100", "-b:a", "80k", str(SFX_OUT / "amb_beach.mp3")])
    print("amb_beach: loop")

# Songs: stereo 128 kbps, no cover art, matched loudness, trailing silence cut so they loop cleanly.
for name, prefix in MUSIC.items():
    f = next((x for x in sorted(SRC.glob("*.mp3")) if x.name.split("-", 1)[-1].startswith(prefix)), None)
    if not f:
        print(f"!! no song for {name}")
        continue
    end_at = tail_silence_start(f)
    af = f"atrim=0:{end_at + 0.15:.2f},afade=t=out:st={max(0, end_at - 0.5):.2f}:d=0.6,loudnorm=I=-16:TP=-1.5"
    run(["ffmpeg", "-y", "-v", "error", "-i", str(f), "-map", "0:a", "-map_metadata", "-1", "-af", af,
         "-ac", "2", "-ar", "44100", "-b:a", "128k", str(MUSIC_OUT / f"{name}.mp3")])
    print(f"music {name}: {f.name} ({end_at:.1f}s)")

Path("src/sfx-list.ts").write_text(
    "// Generated by scripts/prepare-audio.py: how many takes of each sound are in public/sfx/.\n"
    f"export const SFX_TAKES = {json.dumps(sfx_counts, indent=2)} as const;\n\n"
    "export type SfxName = keyof typeof SFX_TAKES;\n"
)
print("wrote src/sfx-list.ts")
