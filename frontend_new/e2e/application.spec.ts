import { test, expect, type Page } from '@playwright/test';

/** Installer l'application et regler ses notifications. La base et le service sont locaux ou simules. */
async function preparer(page: Page, { pseudo = 'ALEX', visites = 1, avant = '' } = {}) {
    await page.addInitScript(({ pseudo, visites, avant }) => {
        if (pseudo) localStorage.setItem('faizers_verb_user', pseudo);
        // La derniere visite date d'un autre jour : aujourd'hui en fera une de plus
        if (visites && !localStorage.getItem('faizers_jours_visite')) localStorage.setItem('faizers_jours_visite', JSON.stringify({ jour: 'avant', n: visites }));
        if (avant) localStorage.setItem('faizers_proposition_appli', avant);
    }, { pseudo, visites, avant });
}
const UA = {
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    facebook: 'Mozilla/5.0 (Linux; Android 14; SM-A155F; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A]',
    firefox: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
};
const proposer = (page: Page) => page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(e, { prompt: async () => { (window as unknown as { demande: number }).demande = 1; }, userChoice: Promise.resolve({ outcome: 'accepted' }) });
    window.dispatchEvent(e);
});

test('rien à la première visite ni sans pseudo ; la carte ensuite, fermée dès qu’on touche ailleurs', async ({ browser, isMobile }, info) => {
    test.setTimeout(90_000);
    for (const cas of [{ visites: 0 }, { pseudo: '' }]) {
        const ctx = await browser.newContext({ userAgent: UA.iphone });
        const page = await ctx.newPage();
        await preparer(page, cas);
        await page.goto('/cheres');
        await page.waitForTimeout(2500);
        await expect(page.getByTestId('proposition-appli')).toHaveCount(0);
        await ctx.close();
    }
    const ctx = await browser.newContext({ userAgent: UA.iphone, viewport: isMobile ? { width: 375, height: 667 } : { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await preparer(page);
    await page.goto('/arena');
    const carte = page.getByTestId('proposition-appli');
    await expect(carte).toBeVisible({ timeout: 10_000 });
    await carte.getByRole('button', { name: 'Voir comment' }).click();
    await expect(carte.getByTestId('appli-gestes')).toContainText('Sur l’écran d’accueil');
    await page.screenshot({ path: info.outputPath('carte.png') });
    const b = (await carte.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(0);
    await page.mouse.click(5, 5);
    await expect(carte).toHaveCount(0);
    // Refusee : pas de deuxieme carte a l'ouverture suivante
    await page.reload();
    await page.waitForTimeout(2500);
    await expect(carte).toHaveCount(0);
    await ctx.close();
});

test('Chrome : notre bouton ouvre la fenêtre du navigateur', async ({ page }) => {
    await preparer(page, { visites: 0 });
    await page.goto('/stats');
    await expect(page.getByTestId('stats-en-bref')).toBeVisible({ timeout: 20_000 });
    await proposer(page);
    await page.getByTestId('stats-application').getByRole('button', { name: 'Installer' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { demande: number }).demande)).toBe(1);
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await expect(page.getByTestId('stats-application')).toContainText('Installée');
});

for (const [nom, texte] of [['iphone', 'Partager'], ['facebook', 'Ouvrir dans le navigateur'], ['firefox', 'menu ⋮ de Firefox']] as const) {
    test(`Stats donne les bons gestes : ${nom}`, async ({ browser }) => {
        const ctx = await browser.newContext({ userAgent: UA[nom] });
        const page = await ctx.newPage();
        await preparer(page, { visites: 0 });
        await page.goto('/stats');
        await page.getByTestId('stats-application').getByRole('button', { name: 'Voir comment' }).click();
        await expect(page.getByTestId('appli-gestes')).toContainText(texte);
        await ctx.close();
    });
}
