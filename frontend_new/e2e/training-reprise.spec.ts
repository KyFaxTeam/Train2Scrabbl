import { test, expect, type Page } from '@playwright/test';

/** En local, la base est une memoire du navigateur (databaseTransport) : rien ne part vers le club. */
async function entrer(page: Page) {
    await page.goto('/verbs');
    await page.getByPlaceholder(/MARIE, ALEX/).fill('ALEX');
    await page.getByRole('button', { name: /Créer le profil/ }).click();
    await expect(page.getByTestId('lot-apprendre')).toBeVisible();
}

const session = (page: Page, mode = 'verbes') => page.evaluate((m) => {
    const s = JSON.parse(localStorage.getItem(`faizers_training_session:ALEX:${m}`) || 'null');
    return s && { id: s.puzzles[s.index]?.id as string, poses: s.poses.length as number, n: s.puzzles.length as number };
}, mode);

const journal = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('faizers_training_historique') || '[]').length as number);

test('la grille se garde : autre onglet, autre club, rechargement', async ({ page }) => {
    test.setTimeout(90_000);
    const erreurs: string[] = [];
    page.on('pageerror', (e) => erreurs.push(e.message));
    await entrer(page);

    await page.getByTestId('lot-plateau').click();
    await expect(page.getByTestId('training-consigne')).toBeVisible({ timeout: 30_000 });
    const depart = await session(page);
    expect(depart?.id).toBeTruthy();

    await page.getByRole('button', { name: /Bêtes/ }).first().click();
    await expect(page.getByTestId('training-consigne')).toBeHidden();
    await page.getByTestId('club-tab-plateau').click();
    await expect(page.getByTestId('training-consigne')).toContainText('lot 1');
    expect((await session(page))?.id).toBe(depart!.id);

    // Un autre club, puis retour par le menu : on retombe sur le Training
    await page.locator('a[href="/cheres"]:visible').first().click();
    await expect(page).toHaveURL(/cheres/);
    await page.locator('a[href="/verbs"]:visible').first().click();
    await expect(page.getByTestId('training-consigne')).toContainText('lot 1');
    expect((await session(page))?.id).toBe(depart!.id);

    await page.reload();
    await expect(page.getByTestId('training-consigne')).toContainText('lot 1', { timeout: 30_000 });
    expect((await session(page))?.id).toBe(depart!.id);

    // Passer compte une fois, et la grille passee ne revient pas
    await page.getByRole('button', { name: /^Passer/ }).click();
    await expect.poll(async () => (await session(page))?.id, { timeout: 30_000 }).not.toBe(depart!.id);
    expect(await journal(page)).toBe(1);
    const suivante = (await session(page))!.id;
    await page.reload();
    await expect(page.getByTestId('training-consigne')).toBeVisible({ timeout: 30_000 });
    expect((await session(page))?.id).toBe(suivante);

    // La solution vue reste affichee au retour, sans etre recomptee
    await page.getByRole('button', { name: 'Voir la solution' }).click();
    await page.getByRole('button', { name: 'Voir le coup sur le plateau' }).click();
    await expect(page.getByTestId('training-context')).toContainText('Solution');
    await page.reload();
    await expect(page.getByTestId('training-context')).toContainText('Solution', { timeout: 30_000 });
    expect(await journal(page)).toBe(2);
    await page.getByRole('button', { name: 'Exercice suivant' }).click();
    await expect(page.getByTestId('training-consigne')).toBeVisible({ timeout: 30_000 });
    expect((await session(page))?.id).not.toBe(suivante);
    expect(erreurs).toEqual([]);
});

test('les jetons poses et l’ordre du chevalet reviennent', async ({ page }) => {
    test.setTimeout(90_000);
    await entrer(page);
    await page.getByTestId('lot-plateau').click();
    await expect(page.getByTestId('training-consigne')).toBeVisible({ timeout: 30_000 });
    // Session ecrite comme le ferait la pose d'un jeton, puis retour sur l'onglet
    await page.getByRole('button', { name: /Bêtes/ }).first().click();
    const ordre = await page.evaluate(() => {
        const k = 'faizers_training_session:ALEX:verbes';
        const s = JSON.parse(localStorage.getItem(k)!);
        const pris = new Set(s.puzzles[s.index].boardConfig.initialTiles.map((t: { row: number; col: number }) => `${t.row},${t.col}`));
        const libre = [...Array(225).keys()].map(i => [Math.floor(i / 15), i % 15]).find(([r, c]) => !pris.has(`${r},${c}`))!;
        s.chevalet.reverse();
        s.chevalet[0].used = true;
        s.poses = [{ row: libre[0], col: libre[1], char: s.chevalet[0].char, rackId: s.chevalet[0].id }];
        localStorage.setItem(k, JSON.stringify(s));
        return s.chevalet.map((t: { id: number }) => t.id).join();
    });
    await page.getByTestId('club-tab-plateau').click();
    await expect(page.getByRole('button', { name: 'Reprendre les jetons posés' })).toBeVisible();
    expect((await session(page))?.poses).toBe(1);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('faizers_training_session:ALEX:verbes')!).chevalet.map((t: { id: number }) => t.id).join())).toBe(ordre);
});

test('le lot : ses mots sont dans le Codex, Retour y ramene', async ({ page }) => {
    await entrer(page);
    await page.getByTestId('lot-apprendre').click();
    await expect(page.getByTestId('codex-dense').locator('li')).toHaveCount(30);
    await page.getByTestId('codex-lot-retour').click();
    await expect(page.getByRole('button', { name: /Lancer la Certification/ })).toBeVisible();
    await page.getByTestId('lot-apprendre').click();
    await expect(page.getByTestId('codex-lot')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('button', { name: /Lancer la Certification/ })).toBeVisible();
    // Quitter le Codex du lot par un onglet : l'onglet Codex remontre tout
    await page.getByTestId('lot-apprendre').click();
    await page.getByRole('button', { name: 'Voir tout le Codex' }).click();
    await expect(page.getByTestId('codex-lot')).toBeHidden();
    await expect(page.getByPlaceholder('Un verbe ou un sens')).toBeVisible();
});

test('lettres cheres et scrabbles : meme page de lot', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem('faizers_verb_user', 'TESTEUR');
        localStorage.setItem('faizers_cheres_intro_vue', '1');
    });
    for (const url of ['/cheres', '/scrabbles', '/scrabbles/8']) {
        await page.goto(url);
        await page.getByTestId('lot-apprendre').click();
        await expect(page.getByTestId('codex-dense').locator('li')).toHaveCount(30);
        await page.getByTestId('codex-lot-retour').click();
        await page.getByTestId('lot-plateau').click();
        await expect(page.getByTestId('training-reviser-lot')).toContainText('Lot 1', { timeout: 30_000 });
    }
});

for (const clavier of [true, false]) {
test(clavier ? 'saisir le mot au clavier et valider avec Entrée' : 'toucher une case puis ses lettres : elles se suivent, et sautent les jetons du plateau', async ({ page }) => {
    test.setTimeout(90_000);
    await entrer(page);
    await page.getByTestId('lot-plateau').click();
    await expect(page.getByTestId('training-consigne')).toBeVisible({ timeout: 30_000 });
    // La solution se pose case par case : premiere case libre, puis les lettres dans l'ordre du mot
    const s = await page.evaluate(() => {
        const x = JSON.parse(localStorage.getItem('faizers_training_session:ALEX:verbes')!);
        const p = x.puzzles[x.index];
        const pris = new Set(p.boardConfig.initialTiles.map((t: { row: number; col: number }) => `${t.row}-${t.col}`));
        const cases = [...p.solution.word].map((lettre: string, i: number) => ({
            lettre, cle: `${p.solution.row + (p.solution.direction === 'V' ? i : 0)}-${p.solution.col + (p.solution.direction === 'H' ? i : 0)}`,
        }));
        return { direction: p.solution.direction as string, cases: cases.filter(k => !pris.has(k.cle)) };
    });
    const premiere = page.locator(`[data-cell="${s.cases[0].cle}"]`);
    await premiere.click();
    await expect(premiere).toHaveAttribute('data-curseur', 'H');
    if (s.direction === 'V') await premiere.click();
    await expect(premiere).toHaveAttribute('data-curseur', s.direction);
    for (const { lettre, cle } of s.cases) {
        await expect(page.locator(`[data-cell="${cle}"]`)).toHaveAttribute('data-curseur', s.direction);
        if (clavier) await page.keyboard.press(lettre.toLowerCase());
        else await page.getByRole('button', { name: `Jeton ${lettre}`, exact: true }).first().click();
        await expect(page.locator(`[data-cell="${cle}"]`)).toContainText(lettre);
    }
    if (clavier) {
        await page.keyboard.press('Enter');
    } else {
        // Toucher un jeton pose le reprend, et la case attend sa remplacante
        const milieu = s.cases[Math.floor(s.cases.length / 2)];
        await page.locator(`[data-cell="${milieu.cle}"]`).click();
        await expect(page.locator(`[data-cell="${milieu.cle}"]`)).toHaveAttribute('data-curseur', s.direction);
        await page.getByRole('button', { name: `Jeton ${milieu.lettre}`, exact: true }).first().click();
        await page.getByRole('button', { name: 'Valider le coup' }).click();
    }
    await expect(page.getByTestId('training-revue-trouves')).toHaveText('1', { timeout: 15_000 });
});
}

test('le Training s’ouvre sur le lot a reviser, sauf si le joueur prefere melanger', async ({ page }) => {
    test.setTimeout(120_000);
    await entrer(page);
    // Lots 1 a 3 valides ; le lot 2 a deux Betes Noires, le lot 3 une seule
    await page.evaluate(async () => {
        const { getBatchWords } = await import(/* @vite-ignore */ '/src/data/masterVerbsDb.ts' as string);
        const { firebaseVerbsService } = await import(/* @vite-ignore */ '/src/services/firebaseVerbsService.ts' as string);
        const p = await firebaseVerbsService.loadPlayerProfile('ALEX', 'ALEX');
        const mots = (i: number) => getBatchWords(i).map((v: { word: string }) => v.word);
        await firebaseVerbsService.savePlayerProfile({
            ...p, validatedBatches: [1, 2, 3], completedBatches: 3, currentBatch: 3,
            blacklistedVerbs: [...mots(1).slice(0, 2), mots(2)[0]],
        });
    });
    await page.goto('/verbs?vue=plateau');
    const pastille = page.getByTestId('training-reviser-lot');
    await expect(pastille).toContainText('Lot 2', { timeout: 30_000 });

    // Tout melanger : ce choix tient au rechargement et a la fin du tirage
    await pastille.click();
    await page.getByTestId('choix-lot-libre').click();
    await expect(pastille).toContainText('Réviser un lot', { timeout: 30_000 });
    await page.evaluate(() => localStorage.removeItem('faizers_training_session:ALEX:verbes'));
    await page.goto('/verbs?vue=plateau');
    await expect(page.getByTestId('training-consigne')).toContainText('de tes lots', { timeout: 30_000 });

    // Choisir un lot remet la revision en route, et c'est lui qui se rouvre
    await pastille.click();
    await page.getByTestId('lot-3').click();
    await expect(pastille).toContainText('Lot 3', { timeout: 30_000 });
    await page.getByRole('button', { name: /^Passer/ }).click();
    await expect(page.getByText(/Passé : ce mot du lot 3/)).toBeVisible();
    await page.getByRole('button', { name: /Bêtes/ }).first().click();
    await page.evaluate(() => localStorage.removeItem('faizers_training_session:ALEX:verbes'));
    await page.getByTestId('club-tab-plateau').click();
    await expect(pastille).toContainText('Lot 3', { timeout: 30_000 });
});
