// Captures du PDF « Mon plan Scrabble » (docs/plan-scrabble). Serveur de dev requis : la base y est locale.
// Usage (depuis frontend_new) : node e2e/captures-pdf.mjs [http://localhost:5180]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5180';
const OUT = '../docs/plan-scrabble/captures';
mkdirSync(OUT, { recursive: true });
const nav = await chromium.launch({ channel: 'chrome' });

/** `apprises` : fiches imposees au plateau, pour illustrer un exemple precis. */
async function page(largeur, hauteur, apprises, pseudo = 'ELONM') {
    const ctx = await nav.newContext({ viewport: { width: largeur, height: hauteur }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    await p.addInitScript((nom) => {
        localStorage.setItem('faizers_verb_user', nom);
        localStorage.setItem('faizers_cheres_intro_vue', '1');
    }, pseudo);
    if (apprises) {
        await p.route('**/src/data/programmesClub.ts*', async (route) => {
            const r = await route.fetch();
            const js = (await r.text()).replace('return fiches.slice(0, combien);', `return ${JSON.stringify(apprises)};`);
            await route.fulfill({ response: r, body: js });
        });
    }
    return p;
}
const photo = (cible, nom) => cible.evaluate(() => {
    // Bandeau de l'apercu local, absent du vrai site
    for (const d of document.querySelectorAll('details')) if (/Essayer les étapes/.test(d.textContent)) d.parentElement.remove();
}).then(() => cible.screenshot({ path: `${OUT}/${nom}.png` })).then(() => console.log(nom));
const demander = (p) => p.getByRole('button', { name: /Lancer la Certification/ }).first().click();

/** Verbes Club demande le pseudo a la premiere visite. */
async function identifier(p) {
    const champ = p.getByPlaceholder(/MARIE, ALEX/i);
    if (!await champ.isVisible().catch(() => false)) return;
    await champ.fill('ELONM');
    await p.getByRole('button', { name: /Créer le profil/ }).click();
    await p.waitForTimeout(3000);
}

// Les quatre programmes : la page du lot, puis le test
const choix = process.argv[3]; // ex. « verbes » pour ne refaire que celles-la
for (const [nom, url] of [['cheres', '/cheres'], ['verbes', '/verbs'], ['sept', '/scrabbles'], ['longs', '/scrabbles/8']].filter(([n]) => !choix || n === choix)) {
    const p = await page(1000, 1000);
    await p.goto(BASE + url);
    await p.waitForTimeout(3500);
    await identifier(p);
    await photo(p, `${nom}-lot`);
    const m = await page(390, 800);
    await m.goto(BASE + url);
    await m.waitForTimeout(3000);
    await identifier(m);
    await photo(m, `${nom}-lot-tel`);
    try {
        await demander(m);
        await m.waitForTimeout(1200);
        await photo(m, `${nom}-test-tel`);
    } catch (e) { console.log(nom, 'test', e.message.split('\n')[0]); }
    await p.context().close(); await m.context().close();
}

// Les plateaux
const plateau = async (nom, mode, apprises) => {
    if (choix && nom !== choix) return;
    const p = await page(760, 900, apprises);
    if (mode === 'verbes') { await p.goto(`${BASE}/verbs`); await p.waitForTimeout(3000); await identifier(p); }
    await p.goto(`${BASE}/training?mode=${mode}`);
    const voir = p.getByRole('button', { name: 'Voir la solution' });
    await voir.waitFor({ timeout: 60000 });
    await p.waitForTimeout(800);
    await photo(p, `plateau-${nom}`);
    await voir.click();
    await p.waitForTimeout(900);
    await photo(p, `plateau-${nom}-bilan`);
    await p.keyboard.press('Escape');
    const fermer = p.getByRole('button', { name: /plateau|Voir|Continuer/i }).last();
    if (await fermer.isVisible().catch(() => false)) await fermer.click().catch(() => {});
    await p.waitForTimeout(900);
    await photo(p, `plateau-${nom}-solution`);
    await p.context().close();
};
await plateau('cheres', 'cheres');
await plateau('sept', 'libre', [{ word: 'TANIERE', mots: ['TANIERE'], length: 7 }]);
await plateau('longs', 'longs', [{ word: 'REMPLACEMENT', mots: ['REMPLACEMENT'], base: 'PLACE', length: 12 }]);
await plateau('verbes', 'verbes').catch((e) => console.log('verbes', e.message.split('\n')[0]));
await nav.close();
