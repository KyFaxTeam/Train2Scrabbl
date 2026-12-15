# -*- coding: utf-8 -*-
"""
Genere frontend_new/src/data/grandsScrabblesDb.ts : les lots de la page /scrabbles.

  SEPT   3000 tirages de 7 lettres, des plus probables aux moins probables, avec
         TOUS leurs mots (100 lots de 30).
  LONGS  1500 tirages pour faire un scrabble de 8 lettres et plus avec des lettres
         deja posees (50 lots de 30). Chaque lot : 18 mots de 8 lettres (une lettre
         d'appui, tiree au hasard a chaque passage) et 12 rallonges de 9 a 15 lettres
         autour d'un vrai mot deja sur la grille (PLACE -> REMPLACEMENT).

Les longs excluent les formes conjuguees et les pluriels simples : la conjugaison se
travaille dans Verbes Club, et un pluriel se deduit.

Usage : py scripts/build_grands_scrabbles.py
"""
import collections, io, math, os
from formes_verbales import W, conjuguees

ICI = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ICI, '..', 'frontend_new', 'src', 'data', 'grandsScrabblesDb.ts')
SAC = dict(A=9, B=2, C=2, D=3, E=15, F=2, G=2, H=2, I=8, J=1, K=1, L=5, M=3, N=6, O=6, P=2, Q=1,
           R=6, S=6, T=6, U=6, V=2, W=1, X=1, Y=1, Z=1)
LOTS_SEPT, LOTS_LONGS = 100, 50
FINALES = ('MENT', 'TION', 'TEUR', 'TRICE', 'ABLE', 'IBLE', 'EUSE', 'ERIE', 'ENCE', 'ANCE', 'ISTE', 'ISME', 'ITE', 'TIQUE')

def chances(lettres):
    """Nombre de facons de tirer ces lettres dans le sac (sans joker)."""
    n = 1
    for c, k in collections.Counter(lettres).items():
        n *= math.comb(SAC[c], k)
    return n

def cle(m): return ''.join(sorted(m))
def simple(m):
    """Ni conjugaison, ni pluriel ou feminin qui se deduit du mot court."""
    if m in conjuguees: return False
    if m.endswith('S') and m[:-1] in W: return False
    if m.endswith('AUX') and m[:-2] + 'L' in W: return False
    return True

groupes = collections.defaultdict(list)
for m in sorted(W):
    if len(m) in (7, 8): groupes[cle(m)].append(m)

sept = sorted((t for t in groupes if len(t) == 7), key=lambda t: (-chances(t), t))[:LOTS_SEPT * 30]
huit = sorted((t for t in groupes if len(t) == 8 and any(simple(m) for m in groupes[t])),
              key=lambda t: (-chances(t), t))[:LOTS_LONGS * 18]

def rallonges(longueurs, combien):
    cand = {}
    for m in sorted(W):
        if len(m) not in longueurs or not simple(m): continue
        k = len(m) - 7
        for i in range(8):
            base = m[i:i + k]
            if base not in W: continue
            reste = m[:i] + m[i + k:]
            p = chances(reste)
            if not p: continue
            # a egalite, une base en tete ou en queue se voit mieux qu'une base au milieu
            s = p * (1.0 if i in (0, 7) else 0.6)
            # Au-dela de 10 lettres, on prefere les finales qui resservent d'un mot a l'autre
            if k >= 4 and m.endswith(FINALES): s *= 8
            if m not in cand or s > cand[m][0]: cand[m] = (s, base, i)
    vus, racines, out = set(), collections.Counter(), []
    for m, (s, base, i) in sorted(cand.items(), key=lambda kv: (-kv[1][0], kv[0])):
        t = (base, cle(m))
        if t in vus or racines[base] >= 2: continue
        vus.add(t); racines[base] += 1
        out.append((base, m))
        if len(out) == combien: break
    return out

r9, r10, r11, r13 = (rallonges(set(l), LOTS_LONGS * 3) for l in ((9,), (10,), (11, 12), (13, 14, 15)))
# Le premier exemple du parcours doit parler a tout le monde
r11 = [('PLACE', 'REMPLACEMENT')] + [x for x in r11 if x[1] != 'REMPLACEMENT'][:LOTS_LONGS * 3 - 1]

anag = collections.defaultdict(list)
besoin = {cle(m) for _, m in r9 + r10 + r11 + r13}
for m in sorted(W):
    if 9 <= len(m) <= 15 and cle(m) in besoin: anag[cle(m)].append(m)

def connu(mots):
    """Le mot vitrine du tirage : un mot simple plutot qu'une forme conjuguee."""
    return sorted(mots, key=lambda m: not simple(m))

# Mots du club absents de l'ODS 8 (GENRER) : ajoutes en fin de fiche, l'ordre des lots ne bouge pas.
ajouts = collections.defaultdict(list)
with io.open(os.path.join(ICI, '..', 'data', 'lexicon_additions.txt'), encoding='utf-8') as f:
    for m in (l.strip() for l in f):
        if m and not m.startswith('#') and m not in W: ajouts[cle(m)].append(m)

L7 = [' '.join(connu(groupes[t]) + ajouts[t]) for t in sept]
LL = []
for lot in range(LOTS_LONGS):
    LL += [' '.join(connu(groupes[t]) + ajouts[t]) for t in huit[lot * 18:lot * 18 + 18]]
    for r in (r9, r10, r11, r13):
        for base, m in r[lot * 3:lot * 3 + 3]:
            LL.append(base + ':' + ' '.join([m] + [x for x in anag[cle(m)] if x != m and base in x]))

ids = [l.split(':')[-1].split()[0] for l in LL]
assert len(L7) == LOTS_SEPT * 30 and len(LL) == LOTS_LONGS * 30, (len(L7), len(LL))
assert len(set(ids)) == len(ids)

with io.open(OUT, 'w', encoding='utf-8', newline='\n') as f:
    f.write("// Fichier genere par scripts/build_grands_scrabbles.py a partir de data/ods8.txt - ne pas editer.\n")
    f.write("// SEPT : tous les mots d'un tirage de 7 lettres. LONGS : mots de 8 lettres, ou \"BASE:MOT AUTRES\".\n")
    f.write("export const SEPT_BRUT = `" + '\n'.join(L7) + "`;\n")
    f.write("export const LONGS_BRUT = `" + '\n'.join(LL) + "`;\n")
print(len(L7), len(LL), os.path.getsize(OUT))
for l in LL[:30]: print(l)
