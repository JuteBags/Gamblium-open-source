#!/usr/bin/env python3
"""Clicks and sweeps for the vertical film, from out/events-v.json, as tracks of their own: out/clicks-v.wav and out/effects-v.wav.
With MUSIC=<the track> it also lays the music under them: out/part-music-v.wav and out/mix-v.wav. The track is never in the repository (CREDITS).
All of it is noise and knocks, nothing tuned, so it cannot clash with the music laid under it. Sweeps are loudest on the cut."""
import json, os, sys
import numpy as np, soundfile as sf
LIB = os.environ['LIB']; sys.path.insert(0, LIB)
from core.audio import sfx
from core.audio.sfx import SR, add, lp, hp, bp, noise, env_exp, t_
HERE = os.path.dirname(os.path.abspath(__file__)); J = json.load(open(HERE + '/out/events-v.json')); EV, DUR = J['ev'], J['dur']
rng = np.random.default_rng(11); out, fx = (np.zeros((int((DUR + 1) * SR), 2), np.float32) for _ in range(2))
G = 10 ** (-float(os.environ.get('CLICK_DB', 12)) / 20)               # how much quieter than in version 2 of the wide film
def tick(p=1.0): return hp(noise(.03), 3000) * env_exp(.03, .004) * .5 + np.sin(2 * np.pi * 1500 * p * t_(.03)) * env_exp(.03, .006)
def knock(f, tau=.03): return (np.sin(2 * np.pi * f * t_(.16)) * env_exp(.16, tau)).astype(np.float32)
def frost(): return bp(noise(.09), 4200, 9500) * env_exp(.09, .014)
def sweep(t, d=.3, g=.24): add(fx, sfx.whoosh(d), t - d * .5, g)      # its loudest point is its middle
SWEEP = {'question': .3, 'test': .3}                                   # the drop needs none: the music's own rise leads into it
swept = []
for e in EV:
    t, k, n = e['t'], e['type'], e.get('n', 0)
    if k == 'shot' and e['k'] in SWEEP: sweep(t, SWEEP[e['k']]); swept.append(round(t, 3))
    if k == 'shot' and e.get('comes'): sweep(t, .24 if e['comes'] == 'whip' else .34, .16); swept.append(round(t, 3))
    if k == 'click': add(out, tick(1.0), t, .5 * G); add(out, knock(210, .012), t, .35 * G)
    if k == 'key': add(out, lp(tick(.9 + .04 * (n % 3)), 4500), t, .45 * G)
    if k == 'done': add(out, lp(tick(.8), 4000), t, .6 * G); add(out, lp(tick(1.1), 5000), t + .07, .6 * G)
    if k == 'gulp': add(out, knock(82, .045), t, .9 * G); add(out, lp(noise(.05), 900) * env_exp(.05, .015), t, .5 * G)
    if k == 'freeze':
        for q in range(8 if n == 9 else 5): add(fx, frost(), t + q * .02, .08 * (1.5 if n == 9 else 1), rng.uniform(-.6, .6))
    if k == 'sleep': add(out, lp(tick(.5), 2600), t, .5 * G * 1.4, rng.uniform(-.4, .4))
    if k == 'land': [add(out, tick(.9 + .02 * q), t + q * .008, .32 * G, rng.uniform(-.6, .6)) for q in range(15)]; add(out, knock(120), t, .8 * G)
    if k == 'light': [add(out, lp(tick(1.1), 5000), t + q * .018, .6 * G, -.5 + q * .2) for q in range(6)]
    if k in ('step', 'mark'): add(out, lp(tick(.8), 4000), t, .7 * G); add(out, knock(180), t, .5 * G)
    if k == 'tighten': add(out, knock(95, .02), t, .9 * G); add(out, lp(tick(.6), 3000), t, .5 * G)
n = int(round(DUR * SR)); out, fx = out[:n], fx[:n]; sf.write(HERE + '/out/clicks-v.wav', out, SR); sf.write(HERE + '/out/effects-v.wav', fx, SR)
print('clicks v', round(len(out) / SR, 3), 's, peak', round(20 * np.log10(np.abs(out).max()), 1), 'dBFS, sweeps on', *swept)

# The music: Ultra Lag, 140 BPM. The film starts at 35.140 in the track, and at bar 33 jumps from 89.998 to 124.283, its last boom: both are bar lines.
if os.environ.get('MUSIC'):
    import subprocess
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.environ['MUSIC'], '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    m = np.frombuffer(raw, np.float32).reshape(-1, 2); A, JUMP, B, X = 35.140, 54.857, 124.283, .012
    i, j, x = int(A * SR), int(JUMP * SR), int(X * SR); mu = np.zeros((n, 2), np.float32); mu[:j] = m[i:i + j]
    b = m[int(B * SR) - x:int(B * SR) + n - j]; r = np.linspace(0, 1, x)[:, None].astype(np.float32); mu[j - x:j] = mu[j - x:j] * (1 - r) + b[:x] * r; mu[j:j + len(b) - x] = b[x:]
    f = int(.03 * SR); mu[:f] *= np.linspace(0, 1, f)[:, None]; f = int(1.0 * SR); mu[-f:] *= np.linspace(1, 0, f)[:, None] ** 1.5
    mu *= 10 ** (float(os.environ.get('MUSIC_DB', -6.5)) / 20); sf.write(HERE + '/out/part-music-v.wav', mu, SR); sf.write(HERE + '/out/mix-v.wav', mu + out + fx, SR, subtype='FLOAT')
    print('mix peak', round(20 * np.log10(np.abs(mu + out + fx).max()), 1), 'dBFS')
