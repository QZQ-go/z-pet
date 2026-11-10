#!/usr/bin/env python3
"""
Z-Pet Promo Sound Score
Based on onetake sfx_palette system
"""

import sys
import os
import numpy as np
from pathlib import Path
import scipy.signal as sig

# Add onetake scripts to path
sys.path.insert(0, str(Path.home() / '.agents/skills/onetake/scripts'))

# Import sound generation functions from sfx_palette
exec(open(Path.home() / '.agents/skills/onetake/scripts/sfx_palette.py').read())
# Now we have: air, glass, wood, sub, bubble, wobble, impulse functions available
SR = 48000

# === Timeline Events ===
# Beat 0-2s: Silhouette drops
# Beat 2-4s: Assembly (3x snap)
# Beat 4-6s: Burst (6x pop)
# Beat 6-8s: Expressions change (subtle)
# Beat 8-9s: Drag customization
# Beat 9-10s: Logo

EVENTS = [
    # Silhouette drop
    {'t': 0.3, 'material': 'wood', 'gain': 0.6, 'pan': 0.0},

    # Assembly snaps (3 pets changing)
    {'t': 2.0, 'material': 'glass', 'gain': 0.7, 'pan': -0.2},
    {'t': 2.6, 'material': 'glass', 'gain': 0.7, 'pan': 0.0},
    {'t': 3.2, 'material': 'glass', 'gain': 0.7, 'pan': 0.2},

    # Burst (6 pets appearing)
    {'t': 4.0, 'material': 'bubble', 'gain': 0.8, 'pan': 0.0},
    {'t': 4.15, 'material': 'bubble', 'gain': 0.6, 'pan': -0.3},
    {'t': 4.30, 'material': 'bubble', 'gain': 0.6, 'pan': 0.3},
    {'t': 4.45, 'material': 'bubble', 'gain': 0.5, 'pan': -0.4},
    {'t': 4.60, 'material': 'bubble', 'gain': 0.5, 'pan': 0.4},
    {'t': 4.75, 'material': 'bubble', 'gain': 0.4, 'pan': -0.2},
    {'t': 4.90, 'material': 'bubble', 'gain': 0.4, 'pan': 0.2},

    # Logo appearance
    {'t': 9.0, 'material': 'wood', 'gain': 0.9, 'pan': 0.0},
]

def main():
    DUR = 10.0

    # Build mix
    mix = np.zeros(int(DUR * SR))

    # Helper to add sound at time t
    def add_sound(snd, t, gain=0.7, pan=0.0):
        start = int(t * SR)
        end = start + len(snd)
        if end > len(mix):
            end = len(mix)
        length = end - start
        # Apply gain and simple stereo pan
        L = gain * (1 - max(0, pan))
        R = gain * (1 + min(0, pan))
        mix[start:end] += snd[:length] * (L + R) / 2  # Simplified mono for now

    # Add all events
    for ev in EVENTS:
        t = ev['t']
        mat = ev['material']
        gain = ev.get('gain', 0.7)
        pan = ev.get('pan', 0.0)

        # Generate sound based on material
        if mat == 'wood':
            snd = wood()
        elif mat == 'glass':
            snd = glass(400)
        elif mat == 'bubble':
            snd = bubble()
        elif mat == 'air':
            snd = air()
        else:
            snd = wood()  # fallback

        add_sound(snd, t, gain, pan)

    # Simple normalization without reverb for now
    wet = mix

    # Normalize to -8 dBFS peak
    peak = np.abs(wet).max()
    if peak > 0:
        wet = wet / peak * 10**(-8/20)

    # Write output as 16-bit WAV
    out_path = Path(__file__).parent / 'sfx.wav'
    from scipy.io import wavfile
    wavfile.write(out_path, SR, (wet * 32767).astype(np.int16))

    # Peak level
    peak_db = 20 * np.log10(np.abs(wet).max())
    print(f"{out_path}: {len(EVENTS)} events, peak {peak_db:.1f} dBFS")

if __name__ == '__main__':
    main()
