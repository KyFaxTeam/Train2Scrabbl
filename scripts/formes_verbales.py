# -*- coding: utf-8 -*-
"""
Part des verbes dans l'ODS : infinitifs reperes et formes conjuguees.

Les modeles de conjugaison PROPOSENT des formes, le dictionnaire TRANCHE : on ne
compte que ce qui est dans data/ods8.txt. Ordre de grandeur (a 1 % pres), pas un
decompte officiel : quelques verbes defectifs echappent aux modeles.

Usage : py scripts/formes_verbales.py   (aussi importe par build_grands_scrabbles.py)
"""
import os
ODS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'ods8.txt')
import io
W=set(l.strip() for l in io.open(ODS,encoding='utf8') if l.strip())
# futur => infinitif
inf=set()
for w in W:
    if w.endswith('IR') and w+'AIENT' in W: inf.add(w)
    elif w.endswith('ER') and w[:-2]+('E' if w.endswith('GER') else '')+'AIENT' in W and w[:-2]+'E' in W: inf.add(w)
    elif w.endswith('RE') and w[:-1]+'AIENT' in W and w+'R' not in W and not (w.endswith('ERE') and w[:-1] in W): inf.add(w)
fam={ # suffixe infinitif : liste de (radical de remplacement, jeu de terminaisons)
}
IMP='AIS AIT IONS IEZ AIENT ANT ONS EZ'.split()
FUT='AI AS A ONS EZ ONT AIS AIT IONS IEZ AIENT'.split()
PRS='S T ENT E ES'.split()
SUB='E ES ENT IONS IEZ'.split()
def ps(v): # passe simple en I ou U ou IN
    return [v+x for x in ('S','T','RENT','SSE','SSES','SSIONS','SSIEZ','SSENT')]+[v+'MES',v+'TES',v+'T']
def pp(x): return [x,x+'E',x+'S',x+'ES']
def F(fut,imp,prs=(),sub=(),psv=(),part=(),extra=()):
    o=[fut+e for e in FUT]+[imp+e for e in IMP]
    for p in prs:o+= [p,p+'S',p+'T',p+'ENT',p+'E',p+'ES',p+'X']
    for s in sub:o+=[s+e for e in SUB]
    for p in psv:o+=ps(p)
    for p in part:o+=pp(p)
    return o+list(extra)
M={
'VENIR':F('VIENDR','VEN',['VIEN'],['VIENN','VEN'],['VIN'],['VENU']),
'TENIR':F('TIENDR','TEN',['TIEN'],['TIENN','TEN'],['TIN'],['TENU']),
'QUERIR':F('QUERR','QUER',['QUIER'],['QUIER','QUER'],['QUI'],['QUIS','QUISE']),
'COURIR':F('COURR','COUR',['COUR'],['COUR'],['COURU'],['COURU']),
'MOURIR':F('MOURR','MOUR',['MEUR'],['MEUR','MOUR'],['MOURU'],['MORT']),
'VETIR':F('VETIR','VET',['VET'],['VET'],['VETI'],['VETU']),
'BOUILLIR':F('BOUILLIR','BOUILL',['BOU'],['BOUILL'],['BOUILLI'],['BOUILLI']),
'FUIR':F('FUIR','FUY',['FUI'],['FUI','FUY'],['FUI'],['FUI']),
'VRIR':F('VRIR','VR',[],['VR'],['VRI'],['VERT']),
'FFRIR':F('FFRIR','FFR',[],['FFR'],['FFRI'],['FFERT']),
'CUEILLIR':F('CUEILLER','CUEILL',[],['CUEILL'],['CUEILLI'],['CUEILLI']),
'SAILLIR':F('SAILLIR','SAILL',[],['SAILL'],['SAILLI'],['SAILLI']),
'DORMIR':F('DORMIR','DORM',['DOR'],['DORM'],['DORMI'],['DORMI']),
'SERVIR':F('SERVIR','SERV',['SER'],['SERV'],['SERVI'],['SERVI']),
'PARTIR':F('PARTIR','PART',['PAR'],['PART'],['PARTI'],['PARTI']),
'SORTIR':F('SORTIR','SORT',['SOR'],['SORT'],['SORTI'],['SORTI']),
'MENTIR':F('MENTIR','MENT',['MEN'],['MENT'],['MENTI'],['MENTI']),
'SENTIR':F('SENTIR','SENT',['SEN'],['SENT'],['SENTI'],['SENTI']),
'REPENTIR':F('REPENTIR','REPENT',['REPEN'],['REPENT'],['REPENTI'],['REPENTI']),
'CEVOIR':F('CEVR','CEV',['COI'],['COIV','CEV'],['CU'],['CU']),
'DEVOIR':F('DEVR','DEV',['DOI'],['DOIV','DEV'],['DU'],['DU']),
'MOUVOIR':F('MOUVR','MOUV',['MEU'],['MEUV','MOUV'],['MU'],['MU']),
'PLEUVOIR':F('PLEUVR','PLEUV',['PLEU'],['PLEUV'],['PLU'],['PLU']),
'POUVOIR':F('POURR','POUV',['PEU'],['PUISS','PEUV'],['PU'],['PU'],['PUIS']),
'SAVOIR':F('SAUR','SAV',['SAI'],['SACH'],['SU'],['SU'],['SACHANT','SACHONS','SACHEZ','SAVENT']),
'VALOIR':F('VAUDR','VAL',['VAU'],['VAILL','VAL'],['VALU'],['VALU']),
'VOULOIR':F('VOUDR','VOUL',['VEU'],['VEUILL','VOUL','VEUL'],['VOULU'],['VOULU'],['VEUILLEZ','VEUILLONS']),
'FALLOIR':F('FAUDR','FALL',['FAU'],['FAILL'],['FALLU'],['FALLU']),
'VOIR':F('VERR','VOY',['VOI'],['VOI','VOY'],['VI'],['VU'],['VOIR'+e for e in FUT]+ps('VU')),
'SSEOIR':F('SSIER','SSEY',['SSOI','SSIED'],['SSEY','SSOI'],['SSI'],['SSIS','SSISE'],['SSIEDS','SSIED']+['SSOY'+e for e in IMP]+['SSOIR'+e for e in FUT]),
'AVOIR':F('AUR','AV',['A'],['AI'],['EU'],['EU'],['AI','AS','A','ONT','AYANT','AYONS','AYEZ','AIT']),
'ETRE':F('SER','ET',['SOI'],['SOI'],['FU'],['ETE'],['SUIS','ES','EST','SOMMES','ETES','SONT','SOYONS','SOYEZ']),
'ALLER':F('IR','ALL',[],['AILL','ALL'],['ALLA'],['ALLE'],['VAIS','VAS','VA','VONT','ALLAI','ALLERENT','ALLATES','ALLAMES']),
'ENVOYER':['ENVERR'+e for e in FUT],
'FAIRE':F('FER','FAIS',['FAI'],['FASS'],['FI'],['FAIT'],['FAITES','FONT']),
'DIRE':F('DIR','DIS',['DI'],['DIS'],['DI'],['DIT'],['DITES']),
'LIRE':F('LIR','LIS',['LI'],['LIS'],['LU'],['LU']),
'ECRIRE':F('ECRIR','ECRIV',['ECRI'],['ECRIV'],['ECRIVI'],['ECRIT']),
'CRIRE':F('CRIR','CRIV',['CRI'],['CRIV'],['CRIVI'],['CRIT']),
'RIRE':F('RIR','RI',['RI'],['RI'],['RI'],['RI']),
'UIRE':F('UIR','UIS',['UI'],['UIS'],['UISI','UI'],['UIT','UI']),
'PRENDRE':F('PRENDR','PREN',['PREND'],['PRENN','PREN'],['PRI'],['PRIS','PRISE']),
'METTRE':F('METTR','METT',['MET'],['METT'],['MI'],['MIS','MISE']),
'BATTRE':F('BATTR','BATT',['BAT'],['BATT'],['BATTI'],['BATTU']),
'INDRE':F('INDR','IGN',['IN'],['IGN'],['IGNI'],['INT']),
'SOUDRE':F('SOUDR','SOLV',['SOU'],['SOLV'],['SOLU'],['SOLU','SOUS','SOUTE']),
'MOUDRE':F('MOUDR','MOUL',['MOUD'],['MOUL'],['MOULU'],['MOULU']),
'COUDRE':F('COUDR','COUS',['COUD'],['COUS'],['COUSI'],['COUSU']),
'AITRE':F('AITR','AISS',['AI'],['AISS'],['U','AQUI'],['U','E']),
'OITRE':F('OITR','OISS',['OI'],['OISS'],['U'],['U']),
'BOIRE':F('BOIR','BUV',['BOI'],['BOIV','BUV'],['BU'],['BU']),
'CROIRE':F('CROIR','CROY',['CROI'],['CROI','CROY'],['CRU'],['CRU']),
'TRAIRE':F('TRAIR','TRAY',['TRAI'],['TRAI','TRAY'],[],['TRAIT']),
'PLAIRE':F('PLAIR','PLAIS',['PLAI'],['PLAIS'],['PLU'],['PLU']),
'TAIRE':F('TAIR','TAIS',['TAI'],['TAIS'],['TU'],['TU']),
'SUIVRE':F('SUIVR','SUIV',['SUI'],['SUIV'],['SUIVI'],['SUIVI']),
'VIVRE':F('VIVR','VIV',['VI'],['VIV'],['VECU'],['VECU']),
'CLURE':F('CLUR','CLU',['CLU'],['CLU'],['CLU'],['CLU','CLUS']),
'CLORE':F('CLOR','CLOS',['CLO'],['CLOS'],[],['CLOS']),
'VAINCRE':F('VAINCR','VAINQU',['VAINC'],['VAINQU'],['VAINQUI'],['VAINCU']),
'ROMPRE':F('ROMPR','ROMP',['ROMP'],['ROMP'],['ROMPI'],['ROMPU']),
}
for w in W:
    for s in M:
        if w.endswith(s) and len(s)>4 and s not in('INDRE','AITRE','OITRE','UIRE'):
            p=w[:-len(s)]
            if sum(p+f in W for f in M[s])>=15: inf.add(w)
inf|={'ETRE','AVOIR','ALLER','VOIR','LIRE','RIRE','DIRE'}
ER='E ES ENT ONS EZ AIS AIT AIENT IONS IEZ AI AS A AMES ATES ERENT ASSE ASSES AT ASSIONS ASSIEZ ASSENT ANT EE EES'.split()
FI=['IS','IT','ISSONS','ISSEZ','ISSENT','ISSAIS','ISSAIT','ISSIONS','ISSIEZ','ISSAIENT','IMES','ITES','IRENT','ISSE','ISSES','ISSANT','I','IE','IES']
RE=['','S','T']+'ONS EZ ENT AIS AIT AIENT IONS IEZ E ES ANT U UE US UES IS IT IMES ITES IRENT ISSE ISSES ISSIONS ISSIEZ ISSENT'.split()
forms=set();n=0
for v in inf:
    c=set()
    if v.endswith('ER') and v!='ALLER':
        r=v[:-2]; R=[r]
        if r[-1:] in 'LT': R.append(r+r[-1])
        if r[-1:]=='Y': R.append(r[:-1]+'I')
        for x in R:
            c|={x+('E' if x.endswith('G') and t[0] in'A O' else '')+t for t in ER}|{x+'ER'+t for t in FUT}|{x+'E' for _ in [0]}
        c.discard(v)
        if v.endswith('ENVOYER'):c|={v[:-7]+f for f in M['ENVOYER']}
    else:
        k=max((s for s in M if v.endswith(s)),key=len,default=None)
        if k: c|={v[:-len(k)]+f for f in M[k]}
        fin=v.endswith('IR') and v[:-2]+'ISSAIENT' in W and k not in('VENIR','TENIR')
        if fin: c|={v[:-2]+t for t in FI}|{v+t for t in FUT}
        elif v.endswith('RE') and not k: c|={v[:-2]+t for t in RE}|{v[:-1]+t for t in FUT}
    c={x for x in c if x in W}
    forms|=c

infinitifs=inf
conjuguees=forms-inf
if __name__=='__main__':
    print(len(W),'mots,',len(inf),'infinitifs,',len(forms),'formes conjuguees,',round(100*len(forms|inf)/len(W),1),'% du dictionnaire')
