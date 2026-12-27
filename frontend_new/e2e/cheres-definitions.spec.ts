import { test, expect, type Page } from '@playwright/test';

/** Le sens des mots dans les Lettres cheres. En local, la base est une memoire du navigateur. */
async function entrer(page: Page) {
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await page.addInitScript(() => {
        localStorage.setItem('faizers_verb_user', 'TESTEUR');
        localStorage.setItem('faizers_cheres_intro_vue', '1');
    });
    await page.goto('/cheres');
    return erreurs;
}

test('le sens est sous les mots du lot, au toucher dans le Codex, jamais pendant la recherche', async ({ page }) => {
    test.setTimeout(90_000);
    const erreurs = await entrer(page);
    await page.getByTestId('lot-apprendre').click();
    await expect.poll(() => page.getByTestId('definition-courte').count()).toBeGreaterThan(25);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByTestId('codex-lot-retour').click();

    await page.getByRole('button', { name: /Lancer la Certification/ }).click();
    await expect(page.getByTestId('verb-rack')).toBeVisible();
    await expect(page.getByTestId('definition-courte')).toHaveCount(0);
    const rack = (await page.getByTestId('verb-tile').allInnerTexts()).join('');
    const mots: string[] = await page.evaluate(async (r) => {
        const { getAnagramRack, EXPENSIVE_ANAGRAM_MAP } = await import(/* @vite-ignore */ '/src/data/expensiveWordsDb.ts' as string);
        return EXPENSIVE_ANAGRAM_MAP[getAnagramRack(r)].map((m: { word: string }) => m.word);
    }, rack.replace(/[^A-Z]/g, ''));
    for (const mot of mots) await page.getByTestId('verb-answer-form').locator('input').fill(mot);
    await expect(page.getByTestId('definition-courte').first()).toBeVisible();
    expect(erreurs).toEqual([]);
});

test('Codex complet : compact, la definition au toucher', async ({ page }) => {
    await entrer(page);
    await page.getByTestId('club-tab-codex').click();
    await page.getByRole('searchbox').fill('KARST');
    const ligne = page.getByTestId('codex-dense').locator('li').filter({ hasText: 'KARST' }).first();
    await expect(ligne.getByTestId('definition-courte')).toHaveCount(0);
    await ligne.getByRole('button').first().click();
    await expect(ligne.getByTestId('definition-courte')).toBeVisible();
});

test('la liste ne contient que des mots du programme, en une ligne', async ({ page }) => {
    await entrer(page);
    const r = await page.evaluate(async () => {
        const { EXPENSIVE_WORD_MAP } = await import(/* @vite-ignore */ '/src/data/expensiveWordsDb.ts' as string);
        const { DEFINITIONS_CHERES } = await import(/* @vite-ignore */ '/src/data/definitionsCheres.ts' as string);
        const d = Object.entries(DEFINITIONS_CHERES as Record<string, string>);
        return {
            part: d.length / Object.keys(EXPENSIVE_WORD_MAP).length,
            hors: d.filter(([m]) => !(m in EXPENSIVE_WORD_MAP)).map(([m]) => m),
            sales: d.filter(([, t]) => /[{}<>[\]]|&\w+;/.test(t) || t.length > 220).map(([m]) => m),
        };
    });
    expect(r.hors).toEqual([]);
    expect(r.sales).toEqual([]);
    expect(r.part).toBeGreaterThan(0.9);
});
