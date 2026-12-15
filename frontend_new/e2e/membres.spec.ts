import { test, expect } from '@playwright/test';

const NOMS = ['KLENZ', 'BILBON', 'JE FINIS LE LOT', 'ELONM', 'MARIE', 'ALEX'];
const LOTS = [17, 7, 7, 3, 2, 0];

for (const { url, section } of [{ url: '/cheres', section: 'cheres_players' }, { url: '/verbs', section: 'players' }]) {
    test(`${url} : l'onglet Membres s'ouvre sur les membres`, async ({ page }, info) => {
        const erreurs: string[] = [];
        page.on('pageerror', (e) => erreurs.push(e.message));
        await page.addInitScript(({ section, noms, lots }) => {
            localStorage.setItem('faizers_cap125_relance_2026_affiche_vue_v2', '1');
            localStorage.setItem('faizers_cheres_intro_vue', '1');
            localStorage.setItem('faizers_verb_user', 'ELONM');
            const players = Object.fromEntries(noms.map((n, i) => {
                const slug = n.replace(/ /g, '_');
                return [slug, {
                    slug, displayName: n, currentBatch: lots[i], completedBatches: lots[i],
                    validatedBatches: Array.from({ length: lots[i] }, (_, k) => k + 1), masteredWordsCount: lots[i] * 30,
                    drawIndex: 0, drawWords: [], streakDays: 1, lastActive: new Date().toISOString(), badges: { sniper: true, lightning: true },
                    stats: { totalDrawsAttempted: 0, totalDrawsCorrect: 0, bestValidationScore: 30 }, blacklistedVerbs: [],
                }];
            }));
            localStorage.setItem('cap125-local-db-v1', JSON.stringify({ verb_mastery: { [section]: players } }));
        }, { section, noms: NOMS, lots: LOTS });
        await page.goto(url);
        await page.waitForTimeout(1500);
        // On quitte une page deja descendue : l'onglet doit s'ouvrir en haut quand meme.
        await page.evaluate(() => document.querySelector('main .overflow-y-auto')!.scrollTo({ top: 1200, behavior: 'instant' }));
        await page.getByRole('button', { name: /Membres|Évolution des membres/ }).first().click();
        const classement = page.getByTestId('classement');
        await expect(classement.getByText('KLENZ')).toBeVisible();
        await page.waitForTimeout(400);
        await page.screenshot({ path: info.outputPath('membres.png') });
        for (const n of NOMS) await expect(classement.getByText(n).first()).toBeInViewport({ ratio: 1 });
        const haut = (await classement.boundingBox())!.y;
        expect((await page.getByTestId('jauge-club').boundingBox())!.y).toBeGreaterThan(haut);
        expect(haut).toBeLessThan(260); // en local, le bandeau d'apercu prend 85 px chez Verbes
        expect(erreurs).toEqual([]);
    });
}
