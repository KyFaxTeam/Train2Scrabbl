import { test, expect, type Page } from '@playwright/test';

/** En local, la base est une memoire du navigateur (databaseTransport) : rien ne part vers le club. */
const profil = (extra: object) => ({
    slug: 'ALEX', displayName: 'ALEX', currentBatch: 0, completedBatches: 0, validatedBatches: [], masteredWordsCount: 0,
    drawIndex: 0, drawWords: [], streakDays: 1, lastActive: new Date().toISOString(), badges: {},
    stats: { totalDrawsAttempted: 0, totalDrawsCorrect: 0, bestValidationScore: 0 }, blacklistedVerbs: [], ...extra,
});
const JOUR = 86_400_000;
const idJour = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const lundiDe = (t: number) => t - ((new Date(t).getDay() + 6) % 7) * JOUR;

async function semer(page: Page, verb_mastery: object, pseudo = 'ALEX') {
    await page.addInitScript(({ verb_mastery, pseudo }) => {
        localStorage.setItem('faizers_cap125_relance_2026_affiche_vue_v2', '1');
        localStorage.setItem('faizers_cheres_intro_vue', '1');
        if (pseudo) localStorage.setItem('faizers_verb_user', pseudo);
        if (!localStorage.getItem('cap125-local-db-v1')) localStorage.setItem('cap125-local-db-v1', JSON.stringify({ verb_mastery }));
    }, { verb_mastery, pseudo });
}

test('Stats montre les quatre catégories, par date', async ({ page }, info) => {
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    const midi = new Date().setHours(12, 0, 0, 0);
    const lundiAvant = lundiDe(midi) - 7 * JOUR;
    const lot = (batchNumber: number, timestamp: number, extra = {}) => ({ type: 'BATCH_VALIDATED', player: 'Alex', batchNumber, score: '30/30', timestamp, ...extra });
    await semer(page, {
        players: { ALEX: profil({ currentBatch: 3, validatedBatches: [1, 2, 3], blacklistedVerbs: ['AGIR'], activeSession: { batchIndex: 3, currentIndex: 11, sessionWords: [], validationScore: 9, sessionErrors: [], lastSaved: midi } }) },
        cheres_players: { ALEX: profil({ currentBatch: 1, validatedBatches: [1] }) },
        club_activity: {
            a: lot(1, midi - 60 * JOUR), b: lot(2, lundiAvant), c: lot(3, lundiAvant), d: lot(1, lundiAvant + JOUR, { challenge: true }),
            e: { ...lot(9, lundiAvant), player: 'KLENZ' },
        },
        cheres_activity: { a: lot(1, midi) },
        activite: { ALEX: { [idJour(midi)]: { verbes: { n: 11, ok: 9, t: 60 } }, [idJour(midi - JOUR)]: { sept: { n: 2, ok: 1, t: 30 } } } },
        lot_reviews: { ALEX: { verbes: { 2: { debut: midi, trouves: { AGIR: midi } } } } },
        training_log: { ALEX: {
            a: { mot: 'X', tirage: 'X', mode: 'verbes', statut: 'trouve', score: 60, top: 80, secondes: 40, date: midi },
            b: { mot: 'Y', tirage: 'Y', mode: 'verbes', statut: 'rate', score: 0, top: 80, secondes: 5, date: midi },
        } },
    });
    await page.goto('/stats');
    await expect(page.getByTestId('stats-place-verbes')).toContainText('3/125', { timeout: 20_000 });
    await expect(page.getByTestId('stats-place-verbes')).toContainText('Lot 4 · 11/30');
    await expect(page.getByTestId('stats-place-verbes')).toContainText('Plateau lot 2 · 1/30');
    await expect(page.getByTestId('stats-place-longs')).toContainText('Lot 1 · à commencer');
    await expect(page.getByText('jours d’affilée')).toBeVisible();
    await expect(page.getByTestId('stats-en-bref')).toContainText(/1\s*lot validé/);
    await expect(page.locator('body')).not.toContainText(/\bXP\b|Achievements|Réponses rapides/);

    const auj = page.getByTestId(`stats-jour-${idJour(midi)}`);
    await expect(auj).toContainText('9/11');
    await expect(auj).toContainText('1/2');
    const plateau = page.getByTestId('stats-plateau').locator('tbody tr').first();
    await expect(plateau).toContainText('38 %');
    await expect(plateau).toContainText('40 s');

    await page.getByRole('button', { name: 'Semaine précédente' }).click();
    await expect(page.getByTestId(`stats-jour-${idJour(lundiAvant)}`)).toContainText('2–3');
    await expect(page.getByTestId(`stats-jour-${idJour(lundiAvant)}`)).not.toContainText('9');
    await expect(page.getByTestId(`stats-jour-${idJour(lundiAvant + JOUR)}`)).toContainText('Défi 1');

    await expect(page.getByTestId('stats-memoire-cheres')).toContainText('tes 30 mots ont été vus');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('stats.png') });
    await page.getByTestId('stats-place-verbes').getByRole('link', { name: /Plateau lot 2/ }).click();
    await expect(page.getByTestId('training-reviser-lot')).toContainText('Lot 2', { timeout: 30_000 });
    expect(erreurs).toEqual([]);
});

test('sans pseudo, Stats le propose', async ({ page }) => {
    await semer(page, {}, '');
    await page.goto('/stats');
    await expect(page.getByTestId('stats-sans-pseudo')).toBeVisible();
});

for (const { url, cle, section, bouton } of [
    { url: '/verbs', cle: 'verbes', section: 'players', bouton: /Lancer la Certification|Certification/ },
    { url: '/cheres', cle: 'cheres', section: 'cheres_players', bouton: /Lancer la Certification|Certification/ },
    { url: '/courts', cle: 'courts', section: 'courts_players', bouton: /Lancer la Certification|Certification/ },
    { url: '/scrabbles', cle: 'sept', section: 'sept_players', bouton: /Lancer la Certification|Certification/ },
    { url: '/scrabbles/8', cle: 'longs', section: 'longs_players', bouton: /Lancer la Certification|Certification/ },
]) {
    test(`${url} : un tirage raté compte une fois dans Stats et entre aux Bêtes Noires`, async ({ page }) => {
        test.setTimeout(100_000);
        await semer(page, { [section]: { ALEX: profil({}) } });
        await page.goto(url);
        await page.getByRole('button', { name: bouton }).first().click();
        const compte = () => page.evaluate((c) => {
            const a = JSON.parse(localStorage.getItem('cap125-local-db-v1') || '{}').verb_mastery?.activite?.ALEX ?? {};
            return (Object.values(a)[0] as Record<string, { n: number; ok: number }> | undefined)?.[c] ?? null;
        }, cle);
        // Le tirage va au bout de son temps (18, 25 ou 40 s)
        await expect.poll(compte, { timeout: 60_000 }).toMatchObject({ n: 1, ok: 0 });
        await page.waitForTimeout(1500);
        expect(await compte()).toMatchObject({ n: 1, ok: 0 });

        // Le lot quitté en route : le raté est déjà au carnet, une seule fois
        const carnet = () => page.evaluate((s) => JSON.parse(localStorage.getItem('cap125-local-db-v1')!).verb_mastery[s].ALEX.blacklistedVerbs ?? [], section) as Promise<string[]>;
        await expect.poll(async () => (await carnet()).length).toBe(1);
        await page.getByRole('button', { name: /Quitter le lot/ }).click();
        await page.getByRole('button', { name: /Bêtes/ }).first().click();
        await expect(page.getByText((await carnet())[0], { exact: true }).first()).toBeVisible();
        expect(await carnet()).toHaveLength(1);
    });
}
