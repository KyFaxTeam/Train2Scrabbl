import { test, expect } from '@playwright/test';

test('EYRA reste obligatoire après un second passage parfait du lot 7', async ({ page }) => {
    await page.goto('/');
    const resultat = await page.evaluate(async () => {
        const service = '/src/services/trainingProgressService.ts';
        const { etatDesLots, lotAReviser } = await import(service);
        const verifier = async (passages: object, plateau?: number) => {
            localStorage.setItem('cap125-local-db-v1', JSON.stringify({ verb_mastery: {
                cheres_players: { ALEX: { validatedBatches: [7] } },
                passages: { ALEX: { cheres: { EYRA: passages } } },
                cheres_word_stats: {
                    EYRA: { ALEX: { f: 1, a: 2, last: 300 } },
                    AY: { AUTRE: { f: 1 } },
                },
                lot_reviews: { ALEX: { cheres: { 7: { trouves: plateau ? { EYRA: plateau } : {} } } } },
            } }));
            const lot = (await etatDesLots('ALEX', 'cheres'))[6];
            return [lot.apprentissage, lot.obligatoires, lot.aFaire, (await lotAReviser('ALEX', 'cheres'))?.lot ?? null];
        };
        const historique = { a: { ok: false, q: 100, s: 5 }, b: { ok: true, q: 300, s: 1 } };
        return [
            await verifier(historique),
            await verifier(historique, 200),
            await verifier({ ...historique, c: { ok: false, q: 400, s: 5 } }, 200),
            await verifier({ b: historique.b }),
            await verifier({}, 200),
        ];
    });
    const obligatoire = ['valide', ['EYRA'], ['EYRA'], 7];
    const fait = ['valide', ['EYRA'], [], null];
    expect(resultat).toEqual([obligatoire, fait, obligatoire, obligatoire, fait]);
});
