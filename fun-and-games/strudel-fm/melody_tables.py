#!/usr/bin/env python3
"""Counts how folk songs move and prints NEXT_STEP and NEXT_DEGREE for strudel-fm.html.

    python3 melody_tables.py        # needs numpy and music21, whose corpus includes the Essen folk song collection

Uses every second song in 2/4, 4/4 or 2/2 with at least 16 notes and a range of two octaves or less.
Values are -10 log p, with half a count added to every cell.
"""
import glob, json, os, re, music21, numpy as np
LETTERS = 'CDEFGAB'

def songs():
    """Each song as a list of scale steps from the tonic; tied notes count once."""
    for f in sorted(glob.glob(os.path.dirname(music21.__file__) + '/corpus/essenFolksong/*.abc')):
        for t in re.split(r'\n(?=X:)', open(f, errors='ignore').read()):
            h = dict(re.findall(r'^([XMLK]):\s*(\S+)', t, re.M))
            if h.get('M') not in ('4/4', '2/4', '2/2', 'C') or 'L' not in h or not re.match('[A-G]', h.get('K', '')): continue
            body = [l for l in t.split('\n') if l and not re.match(r'^[A-Za-z]:|%', l)]
            if '(3' in '\n'.join(body): continue
            steps, tie = [], False
            for line in body:
                for _, note, octave, _, _, dash in re.findall(r"([=_^]*)([A-Ga-gz])([,']*)(\d*)(/*\d*)|(-)", line):
                    if dash: tie = True; continue
                    if note != 'z':
                        s = LETTERS.index(note.upper()) + 7 * note.islower() + 7 * (octave.count("'") - octave.count(',')) - LETTERS.index(h['K'][0])
                        if not (tie and steps and steps[-1] == s): steps.append(s)
                    tie = False
            if len(steps) >= 16 and max(steps) - min(steps) <= 14: yield steps

step, degree, n = np.full((11, 15), .5), np.full((7, 7), .5), 0
for s in list(songs())[::2]:
    n += 1; last = 0
    for a, b in zip(s, s[1:]):
        if abs(b - a) <= 7: step[np.clip(last, -5, 5) + 5, b - a + 7] += 1; degree[a % 7, b % 7] += 1
        last = b - a
cost = lambda p: (-10 * np.log(p)).round().astype(int).tolist()
print(f'// {n} songs')
print('const NEXT_STEP =', json.dumps(cost(step / step.sum(1, keepdims=True)), separators=(',', ':')) + ';')
print('const NEXT_DEGREE =', json.dumps(cost(degree / degree.sum(1, keepdims=True) / (degree.sum(0) / degree.sum())), separators=(',', ':')) + ';')
