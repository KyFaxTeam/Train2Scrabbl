import { test, expect, type Page } from '@playwright/test';

/** En local, la base est une memoire du navigateur (databaseTransport) : rien ne part vers le club. */
async function entrer(page: Page, url: string) {
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await page.addInitScript(() => {
        localStorage.setItem('faizers_verb_user', 'TESTEUR');
        localStorage.setItem('faizers_cheres_intro_vue', '1');
    });
    await page.goto(url);
    return erreurs;
}

const solutions = (page: Page, cle: string) => page.evaluate(async (c) => {
    const { PROGRAMMES } = await import(/* @vite-ignore */ '/src/data/programmesClub.ts' as string);
    return PROGRAMMES[c].lot(0).map((f: { word: string; mots?: string[]; base?: string }) => ({ word: f.word, mots: f.mots ?? [f.word], base: f.base }));
}, cle);

const tri = (s: string) => [...s].sort().join('');

for (const { cle, url, lettres } of [
    { cle: 'sept', url: '/scrabbles', lettres: 7 },
    { cle: 'longs', url: '/scrabbles/8', lettres: 8 },
]) {
    test(`${cle} : lot au format Lettres cheres, certification 30/30, lot suivant ouvert`, async ({ page }) => {
        test.setTimeout(180_000);
        const erreurs = await entrer(page, url);
        await page.getByTestId('lot-apprendre').click();
        await expect(page.getByTestId('codex-dense').locator('li')).toHaveCount(30);
        await page.getByTestId('codex-lot-retour').click();
        await expect(page.getByRole('button', { name: /Lancer la Certification/ })).toBeVisible();
        const lot = await solutions(page, cle);

        await page.getByRole('button', { name: /Lancer la Certification/ }).click();
        for (let i = 0; i < 30; i++) {
            await expect(page.getByText(`Tirage ${i + 1} / 30`)).toBeVisible();
            const rack = await page.getByTestId('verb-tile').allInnerTexts();
            expect(rack).toHaveLength(7);
            const pose = await page.getByTestId('lettres-posees').isVisible()
                ? await page.getByTestId('lettres-posees').locator('span').allInnerTexts() : [];
            if (lettres === 7) expect(pose).toHaveLength(0); else expect(pose.length).toBeGreaterThan(0);
            const cherche = tri([...pose, ...rack].join(''));
            const fiche = lot.find((f: { word: string; base?: string }) => tri(f.word) === cherche && (!f.base || f.base === pose.join('')))!;
            expect(fiche, cherche).toBeTruthy();
            await page.getByTestId('verb-answer-form').locator('input').fill(fiche.mots[fiche.mots.length - 1]);
            await expect(page.getByText('Scrabble trouvé, +50 points')).toBeVisible();
            await page.keyboard.press('Enter');
        }
        await expect(page.getByText(/Lot n°1 validé/)).toBeVisible();
        await page.getByRole('button', { name: /Passer au Lot n°2/ }).click();
        await expect(page.getByText(/Lot n°2 sur/)).toBeVisible();
        expect(erreurs).toEqual([]);
    });
}

test('un tirage passe : les mots s’affichent et on enchaine', async ({ page }) => {
    test.setTimeout(90_000);
    await entrer(page, '/scrabbles');
    await page.getByRole('button', { name: /Lancer la Certification/ }).click();
    await expect(page.getByText('Non trouvé')).toBeVisible({ timeout: 35_000 });
    await page.keyboard.press('Enter');
    await expect(page.getByText('Tirage 2 / 30')).toBeVisible();
});

test('scrabble trouve : 1,5 s de lecture par autre mot, puis le tirage suivant sans perdre de point', async ({ page }) => {
    test.setTimeout(120_000);
    await entrer(page, '/scrabbles');
    const lot = await solutions(page, 'sept');
    await page.getByRole('button', { name: /Lancer la Certification/ }).click();
    const jouer = async (i: number) => {
        await expect(page.getByText(`Tirage ${i} / 30`)).toBeVisible();
        const rack = tri((await page.getByTestId('verb-tile').allInnerTexts()).join(''));
        const fiche = lot.find((f: { word: string }) => tri(f.word) === rack)!;
        await page.getByTestId('verb-answer-form').locator('input').fill(fiche.word);
        await expect(page.getByText('Scrabble trouvé, +50 points')).toBeVisible();
        return fiche.mots.length - 1;
    };
    // L'ordre est tire au sort : avancer jusqu'a un tirage de 5 a 9 mots
    let i = 1, autres = await jouer(i);
    while (autres < 4 || autres > 8) { await page.keyboard.press('Enter'); autres = await jouer(++i); }
    const debut = Date.now();
    await expect(page.getByText(`Tirage ${i + 1} / 30`)).toBeVisible({ timeout: 20_000 });
    const attente = Date.now() - debut;
    expect(attente).toBeGreaterThan(autres * 1500);
    expect(attente).toBeLessThan(autres * 1500 + 3000);
    const session = await page.evaluate(() => JSON.parse(localStorage.getItem('cap125-local-db-v1')!).verb_mastery.sept_players.TESTEUR.activeSession);
    expect(session).toMatchObject({ currentIndex: i, validationScore: i });
});

// Tous les clubs de cette page : un tirage a un seul mot filait en 1,1 s (decembre 2026)
for (const { cle, url } of [
    { cle: 'sept', url: '/scrabbles' }, { cle: 'longs', url: '/scrabbles/8' },
    { cle: 'cheres', url: '/cheres' }, { cle: 'courts', url: '/courts' },
]) {
    test(`${cle} : un tirage a un seul mot, trouve, reste affiche 4 s`, async ({ page }) => {
        test.setTimeout(90_000);
        await entrer(page, url);
        await page.getByRole('button', { name: /Lancer la Certification/ }).click();
        for (let i = 1; i < 30; i++) {
            await expect(page.getByText(`Tirage ${i} / 30`)).toBeVisible();
            const pose = await page.getByTestId('lettres-posees').isVisible()
                ? await page.getByTestId('lettres-posees').locator('span').allInnerTexts() : [];
            const lettres = tri([...pose, ...await page.getByTestId('verb-tile').allInnerTexts()].join(''));
            const mots = await page.evaluate(async ({ c, l, base }) => {
                const { PROGRAMMES } = await import(/* @vite-ignore */ '/src/data/programmesClub.ts' as string);
                const f = PROGRAMMES[c].lot(0).find((x: { word: string; base?: string }) => [...x.word].sort().join('') === l && (!x.base || x.base === base));
                return PROGRAMMES[c].solutions(f.word) as string[];
            }, { c: cle, l: lettres, base: pose.join('') });
            const suivant = page.getByRole('button', { name: /Suivant/ });
            for (const m of mots) {
                if (await suivant.isVisible()) break;
                await page.getByTestId('verb-answer-form').locator('input').fill(m);
            }
            await expect(suivant).toBeVisible();
            if (mots.length > 1) { await page.keyboard.press('Enter'); continue; }
            const debut = Date.now();
            await expect(page.getByText(`Tirage ${i + 1} / 30`)).toBeVisible({ timeout: 8_000 });
            expect(Date.now() - debut).toBeGreaterThan(3500);
            expect(Date.now() - debut).toBeLessThan(5500);
            return;
        }
        throw new Error('aucun tirage a un seul mot');
    });
}

test('le programme Lettres cheres garde son format', async ({ page }) => {
    await entrer(page, '/cheres');
    await expect(page.getByText('Programme de 30 mots Lettres Chères')).toBeVisible();
    await expect(page.getByTestId('lot-apprendre')).toContainText('Les 30 mots');
    await page.getByRole('button', { name: /Lancer la Certification/ }).click();
    await expect(page.getByTestId('verb-rack')).toBeVisible();
    await expect(page.getByTestId('lettres-posees')).toHaveCount(0);
});

test('plateau 8 et + : sept jetons, un mot de 8 lettres ou plus, solution visible', async ({ page }) => {
    test.setTimeout(60_000);
    const erreurs = await entrer(page, '/training?mode=longs');
    const objectif = page.getByTestId('training-longs-objective');
    await expect(objectif).toBeVisible({ timeout: 40_000 });
    expect(Number((await objectif.innerText()).match(/(\d+) lettres/)![1])).toBeGreaterThanOrEqual(8);
    await page.getByRole('button', { name: 'Voir la solution' }).click();
    await expect(page.getByText('Solution révélée')).toBeVisible();
    expect(erreurs).toEqual([]);
});

test('fiches de 7 : la 8e lettre et ses mots, memes mots que l’Arena', async ({ page }) => {
    const erreurs = await entrer(page, '/scrabbles');
    await page.getByTestId('lot-apprendre').click();
    await page.getByRole('button', { name: 'Tout déplier' }).click();
    const ext = page.getByTestId('extensions');
    await expect(ext).toHaveCount(30);
    const tirages: string[] = (await solutions(page, 'sept')).map((f: { word: string }) => tri(f.word));
    await expect(ext.first().getByRole('button')).toBeEnabled({ timeout: 30_000 });

    const { recu, attendu } = await page.evaluate(async (ts) => {
        const { extensionsDe } = await import(/* @vite-ignore */ '/src/services/extensionsTirages.ts' as string);
        const { getDictionary } = await import(/* @vite-ignore */ '/src/services/dictionaryService.ts' as string);
        const recu: Record<string, string[]> = {}, attendu: Record<string, string[]> = {};
        for (const t of ts) recu[t] = (await extensionsDe(t)).flatMap((e: { lettre: string; mots: string[] }) => e.mots.map((m) => e.lettre + m)).sort();
        for (const c of await getDictionary()) for (const e of c.entries) {
            if (ts.includes(e.draw)) attendu[e.draw] = e.extensions.map((x: { letter: string; word: string }) => x.letter + x.word).sort();
        }
        return { recu, attendu };
    }, tirages);
    expect(Object.keys(attendu)).toHaveLength(30);
    // Le lexique du jeu a en plus les mots ajoutes par le club (GENRER) : aucun autre ecart admis.
    const sansAjouts = Object.fromEntries(Object.entries(recu).map(([t, l]) => [t, l.filter((m) => !/^.GENR/.test(m))]));
    expect(sansAjouts).toEqual(attendu);

    await ext.nth(1).getByRole('button').click();
    await expect(ext.nth(1).getByText('+S', { exact: true })).toBeVisible();
    await expect(ext.nth(1).getByRole('link', { name: 'TANIERES' })).toBeVisible();
    expect(erreurs).toEqual([]);
});

test('Codex : plus dans le menu, l’ancien lien ouvre l’Arena', async ({ page }) => {
    const erreurs = await entrer(page, '/codex');
    await expect(page).toHaveURL(/\/arena\?world=explorer/);
    await expect(page.getByPlaceholder('Rechercher...').filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/22.?632 tirages/).first()).toBeVisible({ timeout: 20_000 });
    await page.getByPlaceholder('Rechercher...').filter({ visible: true }).first().fill('BACCARA');
    await expect(page.getByText('AAABCCR').or(page.getByText('BACCARA')).first()).toBeVisible();
    await expect(page.locator('a[href$="/codex"]')).toHaveCount(0);
    expect(erreurs).toEqual([]);
});
