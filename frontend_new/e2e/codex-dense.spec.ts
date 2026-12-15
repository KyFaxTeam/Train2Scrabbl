import { test, expect, type Page } from '@playwright/test';

async function codex(page: Page, url: string) {
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await page.addInitScript(() => {
        localStorage.setItem('faizers_verb_user', 'TESTEUR');
        localStorage.setItem('faizers_cheres_intro_vue', '1');
    });
    await page.goto(url);
    if (url === '/verbs') {
        const pseudo = page.getByPlaceholder(/MARIE, ALEX/);
        await pseudo.waitFor({ timeout: 15_000 });
        await pseudo.fill('TESTEUR');
        await page.getByRole('button', { name: /Créer le profil et commencer/ }).click();
        await expect(pseudo).toBeHidden();
    }
    await page.getByRole('button', { name: /^Codex/ }).first().click();
    await expect(page.getByTestId('codex-dense')).toBeVisible();
    return erreurs;
}

/** Lignes entierement visibles quand la liste est en haut de l'ecran. */
const visibles = (page: Page) => page.evaluate(async () => {
    const liste = document.querySelector('[data-testid=codex-dense]')!;
    liste.scrollIntoView({ block: 'start' });
    await new Promise((r) => setTimeout(r, 300));
    return [...liste.querySelectorAll('li')].filter((li) => {
        const r = li.getBoundingClientRect();
        const bas = document.elementFromPoint(r.left + 10, r.bottom - 4);
        const haut = document.elementFromPoint(r.left + 10, r.top + 4);
        return Boolean(bas && haut && li.contains(bas) && li.contains(haut));
    }).length;
});

for (const { url, mini, deplier, attendu } of [
    { url: '/cheres', mini: 30, deplier: 'SOJA', attendu: 'SOJAS' },
    { url: '/scrabbles', mini: 9, deplier: 'TANIERE', attendu: 'TANIERE' },
    { url: '/scrabbles/8', mini: 9, deplier: 'REMPLACEMENT', attendu: 'REMPLACEMENT' },
    { url: '/verbs', mini: 14, deplier: 'HIER', attendu: 'HIER' },
]) {
    test(`Codex ${url} : beaucoup de mots d'un coup, detail au toucher, pas de debordement`, async ({ page }, info) => {
        test.setTimeout(60_000);
        const erreurs = await codex(page, url);
        const n = await visibles(page);
        console.log(info.project.name, url, n, 'lignes visibles');
        await page.screenshot({ path: info.outputPath('liste.png') });
        expect(n).toBeGreaterThanOrEqual(mini);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

        await page.getByRole('searchbox').fill(deplier);
        const ligne = page.getByTestId('codex-dense').locator('li').filter({ hasText: deplier }).first();
        await ligne.getByRole('button').first().click();
        await expect(ligne.getByRole('link', { name: attendu, exact: true })).toBeVisible();
        await page.screenshot({ path: info.outputPath('detail.png') });
        expect(erreurs).toEqual([]);
    });
}

test('Codex Cheres : toute la liste en descendant, sans page a tourner', async ({ page }) => {
    await codex(page, '/cheres');
    const lignes = page.getByTestId('codex-dense').locator('li');
    expect(await lignes.count()).toBeLessThan(700);
    for (let i = 0; i < 12; i++) { await lignes.last().scrollIntoViewIfNeeded(); await page.waitForTimeout(120); }
    expect(await lignes.count()).toBeGreaterThan(2000);
    await page.getByRole('button', { name: 'J', exact: true }).click();
    await expect(lignes).toHaveCount(301);
});
