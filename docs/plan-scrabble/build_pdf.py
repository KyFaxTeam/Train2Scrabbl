# -*- coding: utf-8 -*-
"""
Compose docs/plan-scrabble/Mon-plan-Scrabble.pdf : HTML -> Chrome -> cases a cocher (PyMuPDF).

Captures : frontend_new/e2e/captures-pdf.mjs. Chiffres : scripts/formes_verbales.py et data/ods8.txt.
Usage : py docs/plan-scrabble/build_pdf.py
"""
import base64, datetime, io, os, subprocess, tempfile
import fitz
from PIL import Image

ICI = os.path.dirname(os.path.abspath(__file__))
CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
SITE = 'https://wwl-faizers.web.app'
SORTIE = os.path.join(ICI, 'Mon-plan-Scrabble.pdf')
DEBUT = datetime.date(2026, 12, 14)
# Premier lot a apprendre dans chaque categorie, lu sur le profil ELONM le 15-12-2026 :
# 3 lots de cheres valides, 45 lots de verbes (le 46 entame), rien encore en 7 et en 8 et +.
DEPART = dict(cheres=4, verbes=46, sept=1, longs=1)

PTS = dict(A=1, B=3, C=3, D=2, E=1, F=4, G=2, H=4, I=1, J=8, K=10, L=1, M=2, N=1, O=1, P=3, Q=8, R=1, S=1, T=1, U=1, V=4,
           W=10, X=10, Y=10, Z=10)


def img(nom, boite=None, largeur=900):
    """Capture recadree (fractions gauche, haut, droite, bas), embarquee en JPEG."""
    i = Image.open(os.path.join(ICI, 'captures', nom + '.png')).convert('RGB')
    if boite:
        l, h = i.size
        i = i.crop((int(boite[0] * l), int(boite[1] * h), int(boite[2] * l), int(boite[3] * h)))
    if i.width > largeur:
        i = i.resize((largeur, round(i.height * largeur / i.width)), Image.LANCZOS)
    b = io.BytesIO(); i.save(b, 'JPEG', quality=88)
    return 'data:image/jpeg;base64,' + base64.b64encode(b.getvalue()).decode()


def jetons(mot, classe=''):
    return f'<span class="jetons {classe}">' + ''.join(f'<i>{c}<sub>{PTS[c]}</sub></i>' for c in mot) + '</span>'


def grille(lignes, colonnes, poses, nouveaux):
    """Un bout de vrai plateau. `poses` et `nouveaux` : {(ligne, colonne): lettre}."""
    lt = {(1, 5), (1, 9), (5, 1), (5, 5), (5, 9), (5, 13), (9, 1), (9, 5), (9, 9), (9, 13), (13, 5), (13, 9)}
    md = {(i, i) for i in (1, 2, 3, 4)} | {(i, 14 - i) for i in (1, 2, 3, 4)}
    ld = {(6, 2), (6, 6), (6, 8), (7, 3), (3, 7), (8, 2), (8, 6), (8, 8), (2, 6), (2, 8), (3, 0)}
    h = ''
    for r in lignes:
        for c in colonnes:
            if (r, c) in nouveaux: h += f'<b class="neuf">{nouveaux[r, c]}<sub>{PTS[nouveaux[r, c]]}</sub></b>'
            elif (r, c) in poses: h += f'<b class="la">{poses[r, c]}<sub>{PTS[poses[r, c]]}</sub></b>'
            else:
                k = 'lt' if (r, c) in lt else 'md' if (r, c) in md else 'ld' if (r, c) in ld else ''
                h += f'<b class="{k}">{k.upper()}</b>'
    return f'<div class="bout" style="grid-template-columns:repeat({len(colonnes)},1fr)">{h}</div>'


def lien(chemin, texte):
    return f'<a class="lien" href="{SITE}{chemin}">{texte}</a>'


PLATEAU = (0.055, 0.075, 0.945, 0.915)
PLATEAU_FIN = (0.055, 0.105, 0.945, 0.915)
TEST = (0, 0.165, 1, 0.83)

JOURS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']
MOIS = ['', 'janv.', 'févr.', 'mars', '', '', '', '', '', '', '', '', 'déc.']
n_case = 0


def case():
    global n_case
    n_case += 1
    return f'<a class="case" href="https://case.local/{n_case}">&#8203;</a>'


def semaine(s):
    lundi = DEBUT + datetime.timedelta(days=7 * s)
    dimanche = lundi + datetime.timedelta(days=6)
    h = (f'<section class="semaine"><h3>Semaine {s + 1}<span>{lundi.day} {MOIS[lundi.month]} au {dimanche.day} {MOIS[dimanche.month]}</span></h3>'
         '<table><thead><tr><th class="j">Jour</th><th class="q">Étape</th><th class="c1">Chères</th><th class="c2">Verbes</th><th class="c3">7 lettres</th>'
         '<th class="c4">8 et +</th><th>Plateau</th><th>Partie</th></tr></thead><tbody>')
    for j in range(7):
        d = lundi + datetime.timedelta(days=j)
        if j < 6:
            k = s * 3 + j // 2
            q = f'<em>{"apprendre" if j % 2 == 0 else "valider"}</em>'
            h += f'<tr class="{"fin" if j % 2 else ""}"><th class="j">{JOURS[j]} {d.day}</th><td class="q">{q}</td>'
            h += ''.join(f'<td><small class="n">{DEPART[c] + k}</small>{case()}</td>' for c in ('cheres', 'verbes', 'sept', 'longs'))
            h += ''.join(f'<td>{case()}</td>' for _ in range(2)) + '</tr>'
        else:
            h += f'<tr class="dim"><th class="j">dim {d.day}</th><td class="q" colspan="5">Bêtes Noires de la semaine, c’est tout {case()}</td><td></td><td>{case()}</td></tr>'
    return h + '</tbody></table><p class="win">Ma little win de la semaine :<span></span></p></section>'


CSS = '''
@page { size: 105mm 187mm; margin: 0 }
* { box-sizing: border-box }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact }
body { margin: 0; font: 11.2pt/1.5 "Segoe UI", sans-serif; color: #22261f; background: #fff }
.page { width: 105mm; height: 187mm; padding: 9mm 8mm 8mm; page-break-after: always; position: relative; overflow: hidden }
.page:last-child { page-break-after: auto }
p { margin: 0 0 3mm; text-wrap: pretty }
h1, h2 { font-family: Georgia, serif; font-weight: 700; line-height: 1.12; text-wrap: balance; margin: 0 }
h2 { font-size: 20pt; margin-bottom: 4mm; letter-spacing: -.01em }
strong { font-weight: 700 }
.lien { color: #0b5f4b; font-weight: 600; text-decoration: underline; text-decoration-thickness: .25mm; text-underline-offset: .7mm }
.couv { background: #0d4a3c; color: #f3eddc; display: flex; flex-direction: column; justify-content: space-between; padding: 14mm 9mm 12mm }
.couv h1 { font-size: 33pt; letter-spacing: -.02em }
.couv p { font-size: 12.5pt; margin: 0 }
.jetons { display: inline-flex; gap: .7mm; vertical-align: middle }
.jetons i { font: 700 11pt/7mm "Segoe UI"; width: 7mm; height: 7mm; text-align: center; background: #f5e4c0; color: #43301c; border-radius: .9mm; box-shadow: inset 0 -.5mm 0 #d5bb86; position: relative }
.jetons sub, .bout sub { position: absolute; right: .5mm; bottom: .1mm; font: 600 4.6pt/1.5 "Segoe UI" }
.jetons.grand i { width: 11.4mm; height: 12.4mm; font-size: 19pt; line-height: 12mm }
.jetons.grand sub { font-size: 6.5pt; right: .9mm }
.jetons.pose i { background: #0f766e; color: #fff; box-shadow: inset 0 -.5mm 0 #0a544e }
.cadre { border-radius: 2.5mm; padding: 4mm; margin: 0 0 3.5mm; background: #f4efe2 }
.cadre p:last-child { margin: 0 }
.chiffre { font: 700 31pt/1 Georgia, serif; display: block; margin-bottom: 1.5mm; letter-spacing: -.02em }
figure { margin: 0 0 3mm } figure img { width: 100%; display: block; border-radius: 1.5mm; border: .25mm solid #d9d3c3 }
figcaption, .note { font-size: 8.8pt; line-height: 1.4; color: #5a5e53; margin-top: 1.3mm }
.deux { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm }
.bandeau { margin: -9mm -8mm 5mm; padding: 9mm 8mm 5mm; color: #fff }
.bandeau h2 { margin: 0 } .bandeau p { margin: 1.5mm 0 0; font-size: 10.2pt }
.cheres { background: #6b21a8 } .verbes { background: #047857 } .sept { background: #1d4ed8 } .longs { background: #0f5c57 } .reel { background: #7a3b12 }
.bout { display: grid; gap: .4mm; background: #c9c2b8; padding: .8mm; border-radius: 1mm; width: 62mm; margin: 0 auto }
.bout b { aspect-ratio: 1; background: #efebe5; font: 600 6pt/1 "Segoe UI"; color: rgba(0,0,0,.35); display: flex; align-items: center; justify-content: center; position: relative }
.bout .lt { background: #4a90b8; color: #fff } .bout .md { background: #e8a7a0 } .bout .ld { background: #bbdde6 }
.bout .la, .bout .neuf { font: 700 14pt/1 "Segoe UI"; background: #e2e8f0; color: #334155 } .bout .neuf { background: #10b981; color: #fff }
.calcul { font: 600 10.5pt/1.55 "Segoe UI"; display: grid; grid-template-columns: 1fr auto; gap: 0 3mm; margin-top: 3mm }
.calcul .tot { border-top: .3mm solid #22261f; margin-top: 1mm; padding-top: 1mm; font-size: 13pt; font-weight: 700 }
.liens { margin: 0; padding: 0; list-style: none } .liens li { padding: 2.2mm 0; border-top: .25mm solid #ddd6c4 } .liens li:last-child { border-bottom: .25mm solid #ddd6c4 }
.jour { width: 100%; border-collapse: collapse; font-size: 10pt } .jour td { padding: 2.1mm 0; border-bottom: .25mm solid #ddd6c4; vertical-align: top } .jour td:last-child { text-align: right; white-space: nowrap; font-weight: 600; padding-left: 3mm }
.jour tr:last-child td { border: 0; font-weight: 700 }
.planning { padding: 7mm 6mm 5mm; display: flex; flex-direction: column; justify-content: space-between }
.semaine h3 { font: 700 13pt/1.2 Georgia, serif; margin: 0 0 1.6mm; display: flex; justify-content: space-between; align-items: baseline } .semaine h3 span { font: 500 9pt "Segoe UI"; color: #5a5e53 }
.semaine table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 7.8pt }
.semaine thead th { font-size: 6.4pt; font-weight: 700; padding: 1mm 0; text-align: center; border-bottom: .35mm solid #22261f; line-height: 1.15 }
.semaine .j { width: 12mm; text-align: left !important; font-weight: 700 } .semaine .q { width: 22mm; text-align: left !important } .semaine .q em { font-style: normal; color: #5a5e53 }
.semaine td { text-align: center; padding: 0; height: 7.6mm; } .semaine tbody th { height: 7.6mm; padding: 0 }
.semaine tr.fin > * { border-bottom: .25mm solid #cfc8b5 } .semaine tr.dim > * { background: #f4efe2 }
.c1 { color: #6b21a8 } .c2 { color: #047857 } .c3 { color: #1d4ed8 } .c4 { color: #0f5c57 }
.semaine .n { font-size: 6.6pt; font-weight: 700; margin-right: .6mm; vertical-align: middle }
.etat { width: 100%; border-collapse: collapse; font-size: 9.6pt; margin-bottom: 3mm } .etat td { padding: 1.8mm 0; border-bottom: .25mm solid #ddd6c4; vertical-align: top } .etat td + td { text-align: right; white-space: nowrap; padding-left: 2mm; font-weight: 700 }
.case { display: inline-block; width: 4.6mm; height: 4.6mm; border: .35mm solid #4b5045; border-radius: .7mm; vertical-align: middle; text-decoration: none; background: #fff } .dim .q .case { margin-left: 2mm }
.win { margin: 2mm 0 0; font-size: 8.8pt; font-weight: 600; display: flex; align-items: flex-end; gap: 2mm; white-space: nowrap } .win span { flex: 1; border-bottom: .25mm dotted #5a5e53 }
'''

P = []
P.append(f'''<div class="page couv"><div><h1>J’ai une rage de gagner.</h1></div>
<div>{jetons("GAGNANT", "grand")}</div>
<p>Et un plan de trois mois pour la calmer, au Scrabble.</p></div>''')

P.append(f'''<div class="page"><h2>Pourquoi je fais ça</h2>
<p>J’ai une rage de gagner que je n’arrive pas moi-même à comprendre. J’aurais besoin de gagner quelque chose pour la calmer.</p>
<p>Actuellement, l’un de mes best talents, c’est le Scrabble. Je vais travailler à créer une little win là, ça va gérer.</p>
<p>Pour le Scrabble, j’ai deux soucis :</p>
<div class="cadre"><p><strong>1. Je ne connais pas tous les mots du dictionnaire.</strong> Il y en a 411 430.</p></div>
<div class="cadre"><p><strong>2. Le peu que je connais, je n’arrive pas à le trouver vite</strong> quand c’est lui le top sur une grille. Le top, c’est le coup qui rapporte le plus.</p></div>
<p>Donc un plan. Je dois m’entraîner à apprendre des mots, et j’ai une plateforme pour ça : juste en mettant un pseudo, j’apprends des mots avec leur définition et je suis testé dans le temps, grâce à des anagrammes.</p>
<p>C’est {lien("", "wwl-faizers.web.app")}</p></div>''')

P.append(f'''<div class="page"><h2>Les règles, en une page</h2>
<p>Chacun a <strong>7 lettres</strong> sur son chevalet. À tour de rôle, on pose un mot sur la grille, accroché à ceux qui y sont déjà.</p>
<p>Chaque lettre a son poids. Plus elle est rare, plus elle vaut :</p>
<div class="cadre"><p>{jetons("E")}&ensp;<strong>1 point.</strong> Il y en a 15 dans le sac.</p><p>{jetons("Y")}&ensp;<strong>10 points.</strong> Il n’y en a qu’un seul sur les 102 jetons.</p></div>
<p>Certaines cases multiplient :</p>
<div class="cadre"><p><strong>LD, LT</strong> : la lettre posée dessus compte double, ou triple.</p><p><strong>MD, MT</strong> : c’est tout le mot qui compte double, ou triple.</p></div>
<p>Et si tu poses tes 7 lettres d’un seul coup, ça s’appelle <strong>un scrabble</strong> : tu gagnes 50 points en plus.</p>
<p>Voilà, tu sais jouer. Maintenant, les quatre catégories de mots que je vais apprendre.</p></div>''')

# --- 1. lettres cheres
P.append(f'''<div class="page"><div class="bandeau cheres"><h2>1. Les lettres chères</h2><p>J, K, Q, W, X, Y, Z</p></div>
<p>Ces lettres rares valent 8 ou 10 points à elles seules. Il est alors utile d’apprendre les mots comme <strong>AY</strong>, un nom masculin : un vin produit à Ay, en Champagne.</p>
<p>Ici le A est déjà sur la grille. Je pose juste le Y, sur une case « lettre compte triple » :</p>
{grille(range(3, 8), range(2, 9), {(4, 4): "P", (5, 4): "A", (6, 4): "R", (7, 4): "I"}, {(5, 5): "Y"})}
<div class="calcul"><span>A</span><span>1</span><span>Y, 10 points × 3</span><span>30</span><span class="tot">AY</span><span class="tot">31 points</span></div>
<p style="margin-top:3mm">31 points avec une seule lettre. Facilement.</p></div>''')
P.append(f'''<div class="page"><h2>Comment je les apprends</h2>
<div class="deux"><figure><img src="{img('cheres-lot-tel', (0, .165, 1, .9))}"><figcaption>Un lot : 30 mots à connaître.</figcaption></figure>
<figure><img src="{img('cheres-test-tel', TEST)}"><figcaption>Le test : les lettres en désordre, 18 secondes.</figcaption></figure></div>
<p>Pour valider un lot, il faut 30 sur 30. Il y a 40 lots pour les mots de 2 à 5 lettres.</p>
<ul class="liens"><li>Apprendre : {lien("/cheres", "les lettres chères")}</li><li>Jouer : {lien("/training?mode=cheres", "les lettres chères sur plateau")}</li></ul></div>''')
P.append(f'''<div class="page"><h2>Puis sur un vrai plateau</h2>
<p>Le mot à trouver, c’est le top de la grille.</p>
<figure><img src="{img('plateau-cheres-solution', (.055, .113, .945, .915))}"><figcaption>ZEK, un prisonnier du goulag. Trois petites lettres, 56 points : ZEK compte double, et le Z transforme en plus ORNE en ORNEZ.</figcaption></figure></div>''')

# --- 2. verbes
P.append(f'''<div class="page"><div class="bandeau verbes"><h2>2. Les verbes</h2><p>Un seul infinitif, des dizaines de mots</p></div>
<p>Rends-toi compte : parmi les <strong>411 430 mots</strong> admis au Scrabble (noms propres et marques exclus, pour que ce soit fair), il y a environ</p>
<div class="cadre"><span class="chiffre" style="color:#047857">275 000</span><p>formes de verbes conjugués, soit <strong>67 %</strong> du dictionnaire. Deux mots sur trois.</p></div>
<p>Et tous ces mots viennent juste d’environ</p>
<div class="cadre"><span class="chiffre" style="color:#047857">7 750</span><p>verbes à l’infinitif.</p></div>
<p>Connaître un infinitif et savoir simplement la règle de conjugaison, ça veut dire être aware d’environ <strong>35 autres mots</strong>. Un poids inimaginable.</p></div>''')
P.append(f'''<div class="page"><h2>Comment je les apprends</h2>
<figure><img src="{img('verbes-lot', (.245, .67, 1, 1))}"><figcaption>Les verbes d’un lot, avec leur définition. « vt » veut dire transitif, « vi » intransitif : ça dit si le participe s’accorde.</figcaption></figure>
<figure style="width:62%;margin:0 auto 3mm"><img src="{img('verbes-test-tel', (0, .335, 1, .63))}"><figcaption>Le test : 18 secondes pour retrouver l’infinitif.</figcaption></figure>
<ul class="liens"><li>Apprendre : {lien("/verbs", "les verbes du club")}</li><li>Jouer : {lien("/training?mode=verbes", "les verbes sur plateau")}</li></ul></div>''')
P.append(f'''<div class="page"><h2>Puis conjugués, sur le plateau</h2>
<p>Tu savais que HIER est aussi un verbe ? Ça veut dire enfoncer un pavé avec une hie. Donc HIER se conjugue, et ils hièrent :</p>
<figure><img src="{img('plateau-verbes-solution', (.055, .077, .945, .915))}"><figcaption>HIÈRENT : 80 points. J’ai appris un seul mot, HIER, et j’en ai trouvé un autre avec la conjugaison.</figcaption></figure></div>''')

# --- 3. sept
P.append(f'''<div class="page"><div class="bandeau sept"><h2>3. Les scrabbles de 7 lettres</h2><p>Finir tout son chevalet d’un coup</p></div>
<p>Quand tu fais un mot de 7 lettres, c’est-à-dire que tu finis toutes tes lettres de ton chevalet, tu obtiens <strong>+50 points</strong>.</p>
<p>Donc il faut prendre toutes les anagrammes qui existent et qui forment un scrabble avec un chevalet. Par exemple, si j’ai :</p>
<p style="text-align:center">{jetons("AEEINRT")}</p>
<div class="cadre"><p>TANIÈRE, TRAÎNÉE, ARÉNITE, ARÉTINE, ATÉRIEN, ENTERAI, ÉREINTA, RATINÉE, RÉAIENT</p><p>Neuf mots avec les mêmes lettres.</p></div>
<p>En sachant toutes ces combinaisons, dès que j’ai ça sur mon chevalet, je suis sûr de ne pas rater un scrabble : il me reste à lui trouver une place.</p>
<p class="note">Il y a 32 230 mots de 7 lettres, pour 22 632 tirages différents. Je commence par les plus probables.</p></div>''')
P.append(f'''<div class="page"><h2>Le gain d’un scrabble</h2>
<figure><img src="{img('plateau-sept-solution', (.055, .077, .945, .915))}"><figcaption>Mes 7 lettres en bas, posées en vert sur la grille : TANIÈRE.</figcaption></figure>
<div class="calcul"><span>TANIÈRE, ÉPIER et NE</span><span>39</span><span>Le bonus du scrabble</span><span>50</span><span class="tot">Total</span><span class="tot">89 points</span></div></div>''')
P.append(f'''<div class="page"><h2>Comment je les apprends</h2>
<div class="deux"><figure><img src="{img('sept-lot', (.268, .73, .625, 1))}"><figcaption>Le lot : chaque tirage avec tous ses mots. On touche un mot pour sa définition.</figcaption></figure>
<figure><img src="{img('sept-test-tel', TEST)}"><figcaption>Le test : 25 secondes pour trouver un scrabble.</figcaption></figure></div>
<p>C’est nouveau sur le site : 100 lots de 30 tirages, exactement comme les verbes et les lettres chères.</p>
<ul class="liens"><li>Apprendre : {lien("/scrabbles", "les scrabbles de 7 lettres")}</li><li>Jouer : {lien("/training?mode=libre", "les 7 lettres sur plateau")}</li></ul></div>''')

# --- 4. longs
P.append(f'''<div class="page"><div class="bandeau longs"><h2>4. Les scrabbles de 8 lettres et plus</h2><p>Avec l’aide de ce qui est déjà posé</p></div>
<p>Tu peux bien aussi créer un mot de 8 lettres ou plus. Tes 7 lettres s’ajoutent à celles de la grille, et les +50 points tombent pareil.</p>
<div class="cadre"><p><strong>Par raccordement.</strong> Mon mot passe par une lettre déjà posée :</p><p>{jetons("O", "pose")} + {jetons("AEINRST")}</p><p>donne <strong>NOTAIRES</strong>, <strong>SÉNIORAT</strong>…</p></div>
<div class="cadre"><p><strong>Par rallongement.</strong> Un mot est déjà là, et je l’allonge :</p><p>{jetons("PLACE", "pose")}</p><p>+ {jetons("EEMMNRT")}</p><p>donne <strong>REM<span style="color:#0f766e">PLACE</span>MENT</strong>, 12 lettres.</p></div>
<p>Pour ça, il faut d’abord connaître ces mots, puis savoir les retrouver à partir d’un bout de 1, 2, 5 ou 8 lettres déjà sur la grille.</p></div>''')
P.append(f'''<div class="page"><h2>PLACE devient REMPLACEMENT</h2>
<div class="deux"><figure><img src="{img('plateau-longs', (.06, .083, .59, .828))}"><figcaption>Avant : PLACE est déjà là.</figcaption></figure>
<figure><img src="{img('plateau-longs-solution', (.073, .107, .586, .828))}"><figcaption>Après : mes 7 lettres, en vert.</figcaption></figure></div>
<div class="cadre"><span class="chiffre" style="color:#0f5c57">86 points</span><p>en un seul coup, dont 50 de bonus.</p></div>
<p>C’est la partie que j’ai fait ajouter au site : 50 lots de 30, et le plateau qui va avec.</p>
<ul class="liens"><li>Apprendre : {lien("/scrabbles/8", "les scrabbles de 8 lettres et +")}</li><li>Jouer : {lien("/training?mode=longs", "les 8 et + sur plateau")}</li></ul></div>''')

# --- etat au depart
P.append('''<div class="page"><h2>Où j’en suis, le 15 décembre</h2>
<p>Lu sur mon pseudo <strong>ELONM</strong>, programme par programme :</p>
<table class="etat">
<tr><td><strong>Verbes</strong><br>validés du 25 sept. au 20 nov., lot 46 entamé (4 sur 30)</td><td>45 lots<br>1 350 verbes</td></tr>
<tr><td><strong>Lettres chères</strong><br>lot 1 le 28 nov., lots 2 et 3 le 14 déc.</td><td>3 lots<br>90 mots</td></tr>
<tr><td><strong>Scrabbles de 7 lettres</strong><br>lot 1 entamé aujourd’hui</td><td>0 lot</td></tr>
<tr><td><strong>Scrabbles de 8 et +</strong><br>pas encore commencé</td><td>0 lot</td></tr>
</table>
<div class="cadre"><p><strong>226 verbes</strong> dans mon carnet de Bêtes Noires : les ratés de mes 45 lots. C’est le chantier de mes dimanches.</p></div>
<p>Donc je ne repars pas de zéro partout. Le plan reprend chaque catégorie <strong>là où j’en suis</strong> : les chères au lot 4, les verbes au lot 46, les deux parcours de scrabbles au lot 1.</p></div>''')

# --- programme
P.append(f'''<div class="page"><div class="bandeau reel"><h2>Le parcours est clair</h2><p>Du 14 décembre 2026 au 14 mars 2027</p></div>
<p>Pour les trois mois qui viennent, chaque jour, j’apprends dans les quatre catégories et je m’entraîne dans les quatre.</p>
<p>Et parce que ce serait con de faire de la musique (les partitions, les notes) sans en jouer, chaque jour je joue <strong>une vraie partie</strong> sur <a class="lien" href="https://woogles.io">woogles.io</a>.</p>
<table class="jour"><tr><td>Lettres chères</td><td>8 min</td></tr><tr><td>Verbes</td><td>8 min</td></tr><tr><td>Scrabbles de 7 lettres</td><td>8 min</td></tr><tr><td>Scrabbles de 8 et +</td><td>8 min</td></tr><tr><td>Plateau : une grille par catégorie</td><td>10 min</td></tr><tr><td>Une partie sur Woogles</td><td>25 min</td></tr><tr><td>Par jour, environ</td><td>1 h 10</td></tr></table>
<p class="note">Je peux couper en deux : apprendre le matin, plateau et partie le soir.</p></div>''')
P.append('''<div class="page"><h2>Pour que ça reste vivable</h2>
<div class="cadre"><p><strong>Un lot, deux jours.</strong> Le premier jour, je lis le lot et je fais un premier test. Le deuxième, je le valide à 30 sur 30.</p></div>
<div class="cadre"><p><strong>Le dimanche, léger.</strong> Pas de nouveau lot. Juste mes Bêtes Noires (les mots ratés, que le site garde pour moi) et ma partie.</p></div>
<div class="cadre"><p><strong>Un jour sans.</strong> Une seule catégorie, dix minutes, et je coche. Je ne saute jamais deux jours de suite.</p></div>
<div class="cadre"><p><strong>En retard ?</strong> Je reprends au lot où j’en suis. Je ne rattrape pas, je continue.</p></div>
<p>Au bout de trois mois, 39 lots de plus dans chaque catégorie :</p>
<table class="etat">
<tr><td>Chères, lot 42 : palier 1 bouclé</td><td>1 260 mots</td></tr>
<tr><td>Verbes, lot 84, et leurs conjugaisons</td><td>2 520 verbes</td></tr>
<tr><td>7 lettres et 8 et +, lot 39 chacun</td><td>2 340 tirages</td></tr>
</table></div>''')

for s in range(0, 13, 2):
    bloc = semaine(s) + (semaine(s + 1) if s + 1 < 13 else '''<div><h2>Et après ?</h2><p>Les lettres chères passent au palier Élite. Les verbes visent le lot 125, la fin de leur premier palier. Le lot 40 m’attend dans les deux parcours de scrabbles.</p><p>Et normalement, d’ici là, la rage est calmée.</p></div>''')
    P.append(f'<div class="page planning">{bloc}</div>')


def main():
    html = '<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>Mon plan Scrabble, trois mois</title><style>' + CSS + '</style><body>' + ''.join(P) + '</body></html>'
    with tempfile.TemporaryDirectory() as t:
        src, brut = os.path.join(t, 'plan.html'), os.path.join(t, 'plan.pdf')
        with io.open(src, 'w', encoding='utf-8') as f: f.write(html)
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--no-pdf-header-footer', f'--user-data-dir={t}\\profil',
                        f'--print-to-pdf={brut}', 'file:///' + src.replace('\\', '/')], check=True, capture_output=True)
        doc = fitz.open(brut)
        faites = 0
        for page in doc:
            for l in [x for x in page.get_links() if x.get('uri', '').startswith('https://case.local/')]:
                page.delete_link(l)
                w = fitz.Widget()
                w.field_type = fitz.PDF_WIDGET_TYPE_CHECKBOX
                w.field_name = 'case_' + l['uri'].rstrip('/').split('/')[-1]
                w.rect = l['from']
                w.text_color = (0.02, 0.47, 0.34)
                w.field_value = False
                page.add_widget(w)
                faites += 1
        doc.set_metadata({'title': 'Mon plan Scrabble, trois mois'})
        doc.save(SORTIE, garbage=4, deflate=True)
        print(doc.page_count, 'pages,', faites, '/', n_case, 'cases,', os.path.getsize(SORTIE) // 1024, 'Ko')
        assert faites == n_case
        doc.close()


if __name__ == '__main__':
    main()
