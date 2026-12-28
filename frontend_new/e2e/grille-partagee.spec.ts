import { test, expect, type Page } from '@playwright/test';

/** Sans fenetre de partage, le lien part au presse-papiers : on le lit ici. */
const sansPartage = (page: Page) => page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { (window as unknown as { copie: string }).copie = t; } }, configurable: true });
});
const copie = (page: Page) => page.evaluate(() => (window as unknown as { copie?: string }).copie ?? '');
const codeDe = (texte: string) => /grille=([0-9A-Z]+-[A-Z]+)$/.exec(texte)?.[1] ?? '';

/** Le top, demande au moteur de la page, puis pose case par case. */
async function jouerLeTop(page: Page, code: string) {
    const jetons = await page.evaluate(async (c) => {
        const { chargerGrille } = await import(/* @vite-ignore */ '/src/services/grillePartagee.ts' as string);
        const p = await chargerGrille(c);
        const prises = new Set(p.boardConfig.initialTiles.map((t: { row: number; col: number }) => `${t.row}-${t.col}`));
        const { word, row, col, direction } = p.solution;
        return [...word as string].map((char, i) => ({ char, cell: `${row + (direction === 'V' ? i : 0)}-${col + (direction === 'H' ? i : 0)}` }))
            .filter(t => !prises.has(t.cell));
    }, code);
    for (const t of jetons) {
        await page.locator(`[data-cell="${t.cell}"]`).click();
        await page.locator('[data-chevalet] button:not([disabled])').filter({ hasText: t.char }).first().click();
    }
    await page.getByRole('button', { name: 'Valider le coup' }).click();
}

test('une grille du Training se partage, et s’ouvre chez quelqu’un sans compte', async ({ page, browser }) => {
    test.setTimeout(90_000);
    await sansPartage(page);
    await page.goto('/cheres?vue=plateau');
    await page.getByRole('button', { name: /Jouer · 5 grilles/ }).click({ timeout: 30_000 });
    const top = await page.getByTestId('training-cheres-top').innerText();
    await page.getByTestId('training-partager').click();
    await expect(page.getByText('Lien copié')).toBeVisible();
    const texte = await copie(page);
    expect(texte).toContain('/training?grille=');
    const code = codeDe(texte);
    expect(code).not.toBe('');

    const autre = await browser.newContext({ viewport: page.viewportSize() });
    const ami = await autre.newPage();
    const erreurs: string[] = [];
    ami.on('pageerror', e => erreurs.push(e.message));
    await sansPartage(ami);
    await ami.goto(`/training?grille=${code}`);
    // Meme grille, meme top que celui annonce a l'envoi
    await expect(ami.getByTestId('training-partage-objective')).toContainText(top, { timeout: 30_000 });
    await expect(ami.getByRole('button', { name: /^Passer/ })).toHaveCount(0);

    await jouerLeTop(ami, code);
    await expect(ami.getByText('Top trouvé !')).toBeVisible({ timeout: 15_000 });
    await ami.getByTestId('training-partager-resultat').click();
    await expect(ami.getByText('Lien copié').first()).toBeVisible();
    expect(await copie(ami)).toContain(`J’ai fait ${top}`);
    expect(codeDe(await copie(ami))).toBe(code);

    // Hors des lots : ni journal, ni session, ni preference de categorie
    const traces = await ami.evaluate(() => Object.keys(localStorage).filter(k => /historique|training_session|training_mode/.test(k)));
    expect(traces).toEqual([]);
    await ami.getByRole('button', { name: 'D’autres grilles' }).click();
    await expect(ami).toHaveURL(/vue=plateau/);
    expect(erreurs).toEqual([]);
    await autre.close();
});

test('voir la solution d’une grille partagee, et lien abime', async ({ page }) => {
    test.setTimeout(60_000);
    // KAPOK au centre (ligne 8, colonnes 6 a 10)
    await page.goto('/training?grille=110KAPOK110-AEINRST');
    await expect(page.getByTestId('training-partage-objective')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Voir la solution' }).click();
    await page.getByRole('button', { name: 'Voir le coup sur le plateau' }).click();
    await expect(page.getByTestId('training-context')).toContainText('Top de la grille');

    for (const abime of ['110KAPOK110', '110KAPOK11-AEINRST', '', '225-AEINRST', '110KAPOK110-AEINRSTU']) {
        await page.goto(`/training?grille=${abime}`);
        await expect(page.getByTestId('grille-illisible')).toBeVisible({ timeout: 15_000 });
    }
});
