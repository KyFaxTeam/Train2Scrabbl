import { test, expect, type Page } from '@playwright/test';

/** Le programme « 4 et 5 lettres ». En local, la base est une memoire du navigateur : rien ne part vers le club. */
async function entrer(page: Page, url: string) {
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await page.addInitScript(() => localStorage.setItem('faizers_verb_user', 'TESTEUR'));
    await page.goto(url);
    return erreurs;
}

const tri = (s: string) => [...s].sort().join('');
type Fiche = { word: string; mots: string[] };

const lireLot = (page: Page, n: number): Promise<Fiche[]> => page.evaluate(async (i) => {
    const { PROGRAMMES } = await import(/* @vite-ignore */ '/src/data/programmesClub.ts' as string);
    return PROGRAMMES.courts.lot(i).map((f: Fiche) => ({ word: f.word, mots: f.mots }));
}, n);

test('donnees : 30 tirages par lot, aucun mot en double, rien d’exclu qui revienne', async ({ page }) => {
    await entrer(page, '/courts');
    const r = await page.evaluate(async () => {
        const { PROGRAMMES, LOT_DES_COURANTS } = await import(/* @vite-ignore */ '/src/data/programmesClub.ts' as string);
        const { VERB_FORMS_RAW } = await import(/* @vite-ignore */ '/src/data/verbForms.ts' as string);
        const p = PROGRAMMES.courts;
        const lots = p.lotsMaitre + p.lotsElite;
        const mots: string[] = p.fiches.flatMap((f: Fiche) => f.mots);
        const tirage = (m: string) => [...m].sort().join('');
        return {
            tailles: [...new Set(Array.from({ length: lots }, (_, i) => p.lot(i).length))],
            vide: p.lot(lots).length,
            doubles: mots.length - new Set(mots).size,
            tirages: p.fiches.length - new Set(p.fiches.map((f: Fiche) => tirage(f.word))).size,
            melanges: p.fiches.filter((f: Fiche) => new Set(f.mots.map(tirage)).size > 1).length,
            hors: mots.filter((m) => !/^[A-IL-PR-V]{4,5}$/.test(m)),
            verbes: mots.filter((m) => m in VERB_FORMS_RAW),
            fin: LOT_DES_COURANTS > p.lotsMaitre && LOT_DES_COURANTS <= lots,
        };
    });
    expect(r).toEqual({ tailles: [30], vide: 0, doubles: 0, tirages: 0, melanges: 0, hors: [], verbes: [], fin: true });
});

test('certification : toutes les anagrammes exigees, 30/30, lot suivant ouvert', async ({ page }) => {
    test.setTimeout(180_000);
    const erreurs = await entrer(page, '/courts');
    await page.getByTestId('lot-apprendre').click();
    await expect(page.getByTestId('codex-dense').locator('ul > li')).toHaveCount(30);
    await page.getByTestId('codex-lot-retour').click();
    const lot = await lireLot(page, 0);
    expect(lot.some((f) => f.mots.length > 1)).toBe(true);

    await page.getByRole('button', { name: /Lancer la Certification/ }).click();
    for (let i = 0; i < 30; i++) {
        await expect(page.getByText(`Tirage ${i + 1} / 30`)).toBeVisible();
        const rack = tri((await page.getByTestId('verb-tile').allInnerTexts()).join(''));
        const fiche = lot.find((f) => tri(f.word) === rack)!;
        expect(fiche, rack).toBeTruthy();
        for (const [k, mot] of fiche.mots.entries()) {
            await page.getByTestId('verb-answer-form').locator('input').fill(mot);
            if (k < fiche.mots.length - 1) await expect(page.getByTestId('verb-answer-form').locator('input')).toHaveValue('');
        }
        await expect(page.getByText('Trouvé', { exact: true })).toHaveCount(fiche.mots.length);
        await page.keyboard.press('Enter');
    }
    await expect(page.getByText(/Lot n°1 validé/)).toBeVisible();
    await page.getByRole('button', { name: /Passer au Lot n°2/ }).click();
    await expect(page.getByText(/Lot n°2 sur/)).toBeVisible();
    expect(erreurs).toEqual([]);
});

test('plateau du lot : la grille annonce un top fait d’un mot du lot', async ({ page }) => {
    test.setTimeout(120_000);
    const erreurs = await entrer(page, '/courts?vue=plateau&lot=1');
    await expect(page.getByTestId('training-courts-objective')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('training-courts-objective')).toContainText(/\d+ pts, avec un mot de [45] lettres/);
    expect(erreurs).toEqual([]);
});

test('codex : l’ordre des lots explique, source citee ; Stats connait la categorie', async ({ page }) => {
    const erreurs = await entrer(page, '/courts');
    await page.getByTestId('club-tab-codex').click();
    await page.getByTestId('classement-courts').locator('summary').click();
    await expect(page.getByTestId('classement-courts')).toContainText('V, H ou F');
    await expect(page.getByRole('link', { name: /Lexique 3.83/ })).toBeVisible();
    await page.goto('/stats');
    await expect(page.getByTestId('stats-place-courts')).toBeVisible();
    expect(erreurs).toEqual([]);
});
