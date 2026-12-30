#!/usr/bin/env python3
"""Score, foley and mix for the Gamblium demo film, from out/events-<h|v>.json: one per edit. 120 BPM, D major pentatonic.
Noise is detuned and scattered; everything Gamblium does is one family of glass and wood, in key."""
import json, os, sys
import numpy as np, soundfile as sf
LIB = os.environ['LIB']; sys.path.insert(0, LIB)
from core.audio import sampler as S
from core.audio import sfx
from core.audio.sfx import SR, add, lp, hp, bp, noise, env_exp, t_
HERE = os.path.dirname(os.path.abspath(__file__)); F = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] in 'hv' else 'h'; J = json.load(open(HERE + f'/out/events-{F}.json')); EV, DUR = J['ev'], J['dur']
if '--credits' in sys.argv: print(S.credits(['marimba', 'vibraphone', 'glockenspiel', 'jazz_bass', 'shaker'])); sys.exit()
S.seed(5); rng = np.random.default_rng(11)
music, foley, clicks, bed = (np.zeros((int((DUR + 1) * SR), 2), np.float32) for _ in range(4))
CLICK_DB = float(os.environ.get('CLICK_DB', 12))                     # how much quieter than in version 2
SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86, 88]          # D E F# A B
def sine(f, d, tau): return (np.sin(2 * np.pi * f * t_(d)) * env_exp(d, tau)).astype(np.float32)
def fade(x, a=.01, b=.05):
    x = x.copy(); n, m = int(a * SR), int(b * SR); x[:n] *= np.linspace(0, 1, n); x[-m:] *= np.linspace(1, 0, m); return x
def kick(v=1): d = .32; tt = t_(d); return np.sin(2 * np.pi * (46 * tt + 9 * (1 - np.exp(-tt * 34)))) * np.exp(-tt * 11) * v
def tick(p=1.0): return hp(noise(.03), 3000) * env_exp(.03, .004) * .5 + np.sin(2 * np.pi * 1500 * p * t_(.03)) * env_exp(.03, .006)
def note(buf, inst, p, t, d, v, g=1, pan=0): add(buf, S.note(inst, p, d, v), t, g, pan)

# The film is a list of shots, all starting on the beat (0.5 s). The music is written from that list.
SHOT = [(e['t'], e['k'], e['d']) for e in EV if e['type'] == 'shot']; AT = {k: (t, d) for t, k, d in SHOT}
def shot_at(t): return [s for s in SHOT if s[0] <= t + 1e-6][-1][1]
def rise(a, b, d): return np.linspace(a, b, int(round(d * SR)))
STOP = AT['mark'][0]; GO = AT['frost'][0]; END = AT['end'][0]

# 45 tabs: a pulse that divides as the wall grows, a fan and a minor drone that rise, then nothing at all.
fan = lp(sfx.brown(STOP), 900); fan = fan * rise(.02, .34, STOP)[:len(fan)] ** 1.1; fan[-int(.004 * SR):] *= np.linspace(1, 0, int(.004 * SR)); add(bed, fan, 0, .6)
t = 0.0
while t < STOP - .02:
    step = .5 if t < 1.5 else .25 if t < 3.5 else .125
    add(music, kick(), t, .42 + .06 * t); t += step
for k, t in enumerate(np.arange(1, STOP - .01, .125)): note(music, 'marimba', [50, 50, 53, 50, 56, 50, 53, 57][k % 8] + (1 if t > 4 else 0) + (12 if t > 4.75 else 0), t, .2, .35 + .06 * t, .55, [-.4, .4][k % 2])
dr = STOP - 1; drone = sum(np.sin(2 * np.pi * f * t_(dr)) * a for f, a in [(73.4, .5), (77.8, .3), (110.6, .25)]); drone = drone * rise(0, 1, dr)[:len(drone)] ** 1.5; add(music, fade(drone, .01, .004), 1, .2)

# Gamblium: a quick marimba over bass, kick and shaker. D  Bm  Gmaj7  A, one chord a bar (2 s).
CH = [[50, 57, 62, 66], [47, 54, 62, 66], [43, 55, 59, 66], [45, 57, 61, 64]]; PAT = [0, 2, 3, 1, 2, 3, 0, 2, 1, 3, 2, 0, 3, 2, 1, 2]
# Chapters: thin for the tabs, fullest for Media, lighter for Files, building through Tools. 1 light, 2 groove, 3 all of it.
LEVEL = {'frost': 1, 'comment': 1, 'numbers': 1, 'costs': 2, 'dial': 2, 'limit': 2, 'files': 2, 'pdf': 2, 'race': 2, 'magnet': 2, 'signed': 2, 'screenshot': 2, 'phone': 2, 'tools': 2, 'watch': 2}
ASK = (AT['agent'][0] + 2.75, AT['agent'][0] + 4.8)                     # the permission card: almost nothing, until the answer
def level(t): return 0 if ASK[0] <= t < ASK[1] else LEVEL.get(shot_at(t), 3)
def lead(t):                                                          # in the volume shot one layer of the music follows the slider
    a, d = AT['volume']; x = np.clip((t - a - .75) / 1.5, 0, 1); return .55 * (.6 + 1.3 * x) if a <= t < a + d else .55
n = 0
for t in np.arange(GO, END - .01, .125):
    k = n % 16; ch = CH[(n // 16) % 4]; lv = level(t); n += 1
    if lv >= 2 or (lv == 1 and k % 2 == 0): note(music, 'marimba', ch[PAT[k]] + 12, t, .35, .34 + .16 * (k % 4 == 0) + .04 * lv, lead(t), [-.35, .2, .35, -.15][k % 4])
    if lv and k in ((0, 6, 10) if lv > 1 else (0,)): note(music, 'jazz_bass', ch[0] - 12 + (12 if k == 10 else 0), t, .9 if k == 0 else .4, .62, .6)
    if lv > 1 and k % 4 == 0: add(music, kick(), t, .40)
    if lv > 1 and k % 2 == 0: add(music, S.hit('shaker', None, .55 if k % 4 == 2 else .3), t, .17, .25)
    if lv > 2 and k % 8 == 4: add(music, hp(noise(.12), 1600) * env_exp(.12, .028), t, .16, -.1); add(music, hp(noise(.03), 2400) * env_exp(.03, .006), t + .012, .12, .12)
    if k == 0: [note(music, 'vibraphone', p + 12, t, 1.9, .3, .17, (i - 1.5) * .35) for i, p in enumerate(ch)]
for i, p in enumerate([62, 66, 69, 74, 81]): note(music, 'vibraphone', p, AT['numbers'][0] + 3, 2, .5, .36, (i - 2) * .3)
for i, p in enumerate([38, 50, 57, 62, 66, 69, 74]): note(music, 'vibraphone' if p > 52 else 'marimba', p, END, 5, .6, .55, (i - 3) * .2)
note(music, 'jazz_bass', 38, END, 4, .7, .6); note(music, 'glockenspiel', 86, END + .5, 4, .3, .22); note(music, 'glockenspiel', 93, END + 1, 4, .22, .16)

SWEPT = []                                                             # where a sweep is already loudest
def whoosh(t, d=.3, g=.24, pan=0):                                    # loudest at t; one that would peak just before a cut peaks on the cut, once
    t = next((c for c, *_ in SHOT if 0 < c - t <= .5), t)
    if any(abs(t - q) < .05 for q in SWEPT): return
    SWEPT.append(t); add(foley, sfx.whoosh(d), t - d * .5, g, pan)
for e in EV:
    t, k = e['t'], e['type']; pan = float(np.clip(e.get('pan', 0), -1, 1)) * .8; i = e.get('n', 0)
    if k == 'spawn': add(foley, tick(2 ** (rng.uniform(-7, 7) / 12)), t, .26, rng.uniform(-.9, .9)); add(foley, sine(rng.uniform(300, 900), .09, .02), t, .10, rng.uniform(-.9, .9))
    if k == 'use': note(foley, 'glockenspiel', SCALE[4 + i], t, .5, .45, .26, -.5 + i * .2)
    if k == 'bar': whoosh(t, .4, .26)
    if k == 'tap': note(foley, 'glockenspiel', 86, t, 1.2, .55, .55); note(foley, 'vibraphone', 74, t, 1.2, .4, .3)
    if k == 'iris': whoosh(t + .1, .5, .4)
    if k == 'logo': add(foley, sfx.thump(1, 55), t, .6); [note(foley, 'vibraphone', p, t, 1.6, .5, .3) for p in (62, 69, 74, 78)]
    if k == 'wall': [add(foley, tick(1 + .03 * q), t + q * .008, .08, rng.uniform(-.7, .7)) for q in range(20)]
    if k == 'frost': note(foley, 'glockenspiel', SCALE[e['i'] % 8] + 12, t, .4, .22, .13, pan); add(foley, hp(noise(.05), 5200) * env_exp(.05, .010), t, .05, pan)
    if k == 'sleep': note(foley, 'marimba', SCALE[max(0, 11 - i * 12 // 28)], t, .3, .3, .22, rng.uniform(-.6, .6))
    if k == 'crack':
        for q in range(12): add(foley, bp(noise(.07), 2600, 9000) * env_exp(.07, .008), t + rng.random() * .22, .09, rng.uniform(-.5, .5))
        for q in range(5): note(foley, 'glockenspiel', SCALE[6 + q % 5] + 12, t + .02 + q * .03, .6, .35, .16, rng.uniform(-.6, .6))
    if k in ('open', 'close', 'whip'): whoosh(t, .3, .26)
    if k == 'key': add(foley, tick(rng.uniform(.75, 1.05)), t, .09, rng.uniform(-.2, .2))
    if k == 'pop': note(foley, 'marimba', 74, t, .3, .5, .4); note(foley, 'marimba', 81, t + .05, .3, .4, .3)
    if k == 'digit': add(foley, sfx.thump(1, 60), t, .6 if i else .45); [add(foley, tick(1.2), t - .65 + (1 - (1 - q / 12) ** .5) * .65, .07) for q in range(12)]
    if k == 'click':                                                  # in the background (owner): soft, under the music, lower still where it is quiet
        g = 10 ** (-(CLICK_DB + (6 if ASK[0] <= t <= ASK[1] else 0)) / 20); add(clicks, lp(tick(.55), 4000), t, .6 * g); add(clicks, lp(tick(.8), 4000), t + .06, .3 * g)
    if k == 'lane': note(foley, 'glockenspiel', SCALE[5 + i], t, .5, .4, .28, -.3 + .2 * i)
    if k == 'step': note(foley, 'glockenspiel', SCALE[3 + i % 8], t, .4, .4, .24, -.4 + .07 * i); add(foley, tick(1), t, .18)
    if k == 'drop': note(foley, 'marimba', 53, t, .5, .6, .6); note(foley, 'marimba', 47, t + .12, .5, .6, .5)
    if k == 'drop2': [note(foley, 'marimba', p, t + q * .05, .3, .5, .36) for q, p in enumerate((81, 78, 74, 69))]
    if k in ('keep', 'done'): [note(foley, 'glockenspiel', p, t + q * .08, .8, .42, .28) for q, p in enumerate((81, 86) if k == 'keep' else (78, 81, 86))]
    if k == 'ping': [note(foley, 'vibraphone', p, t + q * .1, 1.2, .55, .36) for q, p in enumerate((78, 86))]
    if k == 'send': whoosh(t + .15, .4, .28); note(foley, 'marimba', 78, t, .3, .4, .3)
    if k == 'fold': whoosh(t + .2, .5, .34)
    if k == 'end': add(foley, sfx.thump(1, 48), t, .7)

music, foley, clicks = S.room(music, size=.35, mix=.10), S.room(foley, size=.3, mix=.10), S.room(clicks, size=.3, mix=.10)
tap = [e['t'] for e in EV if e['type'] == 'tap'][0]
for b in (music, foley, clicks):                                         # the noise is cut dead: nothing of it rings past the stop
    a = int(tap * SR); b[a - 96:a] *= np.linspace(1, 0, 96)[:, None]
print('sweeps', *(round(q, 2) for q in SWEPT))
n = min(len(music), len(foley), len(clicks), len(bed), int(DUR * SR))
def levelled(x): x = x[:n].copy(); x[:int(tap * SR)] *= .66; x[int(tap * SR):] *= 1.35; f = int(1.0 * SR); x[-f:] *= np.linspace(1, 0, f)[:, None] ** 1.5; return x
PARTS = {'music': levelled(music * .85), 'effects': levelled(foley[:n] + bed[:n]), 'clicks': levelled(clicks)}; mix = sum(PARTS.values())
# To -14 LUFS under a -3.6 dB ceiling (AAC adds peaks of its own), peaks between samples included, so the muxer has nothing left to squeeze: a look-ahead limiter, its drive set by measuring.
import re, subprocess
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.signal import resample_poly
OUT, CEIL = HERE + f'/out/mix-{F}.wav', 10 ** (-3.6 / 20)
def limited(x, g):
    x = np.tanh(x * g * .5) / .5; w = int(.008 * SR); need = np.minimum(1, CEIL / np.maximum(maximum_filter1d(np.abs(resample_poly(x, 4, 1)).max(1)[:len(x) * 4].reshape(-1, 4).max(1), 2 * w + 1), 1e-9))
    hold = -maximum_filter1d(-need, 2 * w + 1); return x * uniform_filter1d(hold, w)[:, None]
mix = np.stack([lp(mix[:, c], 14500) for c in (0, 1)], 1)      # the AAC encoder breaks up on dense sound above this
drive = .8 / np.abs(mix).max(); loud = None
for _ in range(6):
    sf.write(OUT, limited(mix, drive).astype(np.float32), SR); log = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', OUT, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'], capture_output=True, text=True).stderr
    loud = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', log)[-1])
    if abs(loud + 14) < .2: break
    drive *= 10 ** ((-14 - loud) / 20 * 1.15)
for k, x in PARTS.items(): sf.write(HERE + f'/out/part-{k}-{F}.wav', (x * drive).astype(np.float32), SR, subtype='FLOAT')   # each part at its level in the mix, before the limiter: new music needs no new picture
print('mix', F, round(len(mix) / SR, 2), 's,', loud, 'LUFS')

# Subtitles from the same events, for players that show them.
cues = [{'t0': e['t'], 't1': e['to'], 'text': e['s']} for e in EV if e['type'] == 'cap']; a, d = AT['numbers']
cues += [{'t0': a + .2, 't1': a + d - .3, 'text': 'RAM in use, the same 45 tabs, 6 in use, after 8 minutes: Brave 4.4 GB, Gamblium 1.8 GB.\n16 GB laptop, 1 to 3 GB free once loaded. Both as installed, median of 3. 22 to 28 of Gamblium\'s tabs were asleep; they reload when opened.'}, {'t0': END + .3, 't1': DUR, 'text': 'Gamblium, a Windows browser built on Brave. Free and open source.'}]
json.dump(sorted(cues, key=lambda c: c['t0']), open(HERE + f'/out/cues-{F}.json', 'w', encoding='utf-8'), ensure_ascii=False)
