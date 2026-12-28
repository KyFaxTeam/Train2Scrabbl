/**
 * Partager un texte et un lien : la fenetre de partage du telephone (WhatsApp y
 * est), sinon le presse-papiers, sinon WhatsApp dans un nouvel onglet.
 */
export async function partager(titre: string, texte: string, url: string): Promise<'partage' | 'copie' | 'annule'> {
    if (typeof navigator.share === 'function') {
        try {
            await navigator.share({ title: titre, text: texte, url });
            return 'partage';
        } catch {
            return 'annule'; // on n'insiste pas
        }
    }
    try {
        await navigator.clipboard.writeText(`${texte} ${url}`);
        return 'copie';
    } catch {
        window.open(`https://wa.me/?text=${encodeURIComponent(`${texte} ${url}`)}`, '_blank', 'noopener');
        return 'partage';
    }
}
