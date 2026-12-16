import React, { useState, useRef } from 'react';
import { clsx } from 'clsx';
import { BOARD_SIZE, getBonusType } from '../../constants';
import { BoardTile } from './BoardTile';
import { ArrowRight, ArrowDown } from 'lucide-react';

/** La case ou ira la prochaine lettre, et le sens dans lequel on avance ensuite. */
export interface Curseur { row: number; col: number; direction: 'H' | 'V' }

interface ArenaBoardProps {
    initialTiles: { row: number; col: number; char: string }[];
    placedTiles: { row: number; col: number; char: string; rackId: number }[];
    /**
     * La correction : le coup attendu, montré sur le plateau après validation.
     * Voir le mot écrit dans une fenêtre n'apprend pas où il se collait.
     */
    solutionTiles?: { row: number; col: number; char: string }[];
    onCellClick: (row: number, col: number) => void;
    curseur: Curseur | null;
    onCurseur: (c: Curseur) => void;
    /** Clavier : une lettre a poser au curseur, ou la precedente a reprendre. */
    onLettre: (char: string) => void;
    onEffacer: () => void;
    onDropTile?: (rackId: number, row: number, col: number) => void;
    /** Sans plafond de 520 px : le parent fixe la taille (l'entrainement ajuste le plateau a l'espace libre). */
    fluid?: boolean;
    /** Saisie au doigt d'un jeton deja pose : on peut le deplacer ou le rendre au chevalet. */
    onPlacedTouchStart?: (e: React.TouchEvent, char: string, rackId: number) => void;
    /** Points du coup en cours de pose, affiches en pastille sur la derniere lettre du mot. */
    scoreBadge?: { row: number; col: number; score: number };
}

const BONUS_LABELS: Record<string, string> = {
    'TW': 'MT', 'DW': 'MD', 'TL': 'LT', 'DL': 'LD', 'CENTER': '★'
};

const BONUS_TEXT_COLORS: Record<string, string> = {
    'TW': 'text-red-100',
    'DW': 'text-rose-900/50',
    'TL': 'text-sky-100',
    'DL': 'text-sky-800/50',
    'CENTER': 'text-rose-900/50'
};

export const ArenaBoard: React.FC<ArenaBoardProps> = ({
    initialTiles,
    placedTiles,
    solutionTiles,
    onCellClick,
    curseur,
    onCurseur,
    onLettre,
    onEffacer,
    onDropTile,
    fluid = false,
    onPlacedTouchStart,
    scoreBadge
}) => {
    const [dragOverCell, setDragOverCell] = useState<{ r: number, c: number } | null>(null);
    const boardRef = useRef<HTMLDivElement>(null);

    const handleCellClick = (r: number, c: number) => {
        onCellClick(r, c);
        boardRef.current?.focus({ preventScroll: true });
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (!curseur || e.ctrlKey || e.metaKey || e.altKey) return;
        const { row, col, direction } = curseur;
        const aller = (r: number, c: number) => onCurseur(
            { row: Math.max(0, Math.min(BOARD_SIZE - 1, r)), col: Math.max(0, Math.min(BOARD_SIZE - 1, c)), direction }
        );
        if (e.key === 'ArrowUp') aller(row - 1, col);
        else if (e.key === 'ArrowDown') aller(row + 1, col);
        else if (e.key === 'ArrowLeft') aller(row, col - 1);
        else if (e.key === 'ArrowRight') aller(row, col + 1);
        else if (e.key === 'Backspace') onEffacer();
        else if (/^[a-zA-Z]$/.test(e.key)) onLettre(e.key.toUpperCase());
        else return;
        e.preventDefault();
    };

    // Drag & drop handlers for cells
    const handleDragOver = (e: React.DragEvent, r: number, c: number) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDragOverCell({ r, c });
    };

    const handleDragLeave = () => {
        setDragOverCell(null);
    };

    const handleDrop = (e: React.DragEvent, r: number, c: number) => {
        e.preventDefault();
        setDragOverCell(null);
        const rackId = parseInt(e.dataTransfer.getData('text/rackId'), 10);
        const char = e.dataTransfer.getData('text/char');
        if (!isNaN(rackId) && char && onDropTile) {
            onDropTile(rackId, r, c);
        }
    };

    const renderCell = (row: number, col: number) => {
        const bonus = getBonusType(row, col);
        const isCenter = row === 7 && col === 7;
        const initialTile = initialTiles.find(t => t.row === row && t.col === col);
        const placedTile = placedTiles.find(t => t.row === row && t.col === col);
        const solutionTile = solutionTiles?.find(t => t.row === row && t.col === col);
        const tile = solutionTile || initialTile || placedTile;

        const isActive = curseur?.row === row && curseur?.col === col;
        const isDragTarget = dragOverCell?.r === row && dragOverCell?.c === col;
        const bonusKey = isCenter && !bonus ? 'CENTER' : bonus;

        // Background color
        let bgColor = 'var(--color-cell-empty)';
        if (!tile && bonusKey) {
            bgColor = `var(--color-bonus-${bonusKey === 'CENTER' ? 'center' : bonusKey.toLowerCase()})`;
        }

        return (
            <div
                key={`${row}-${col}`}
                data-cell={`${row}-${col}`}
                data-curseur={isActive ? curseur.direction : undefined}
                onClick={() => handleCellClick(row, col)}
                onDragOver={(e) => handleDragOver(e, row, col)}
                onDragLeave={handleDragLeave}
                onDrop={(e) => handleDrop(e, row, col)}
                className={clsx(
                    "aspect-square flex items-center justify-center relative select-none cursor-pointer",
                    "rounded-sm transition-all duration-75",
                    isActive && "z-10 ring-2 ring-amber-400 ring-offset-1",
                    isDragTarget && !tile && "z-10 ring-2 ring-amber-400 ring-offset-1 brightness-110",
                    !tile && !isActive && !isDragTarget && "hover:brightness-[0.92]"
                )}
                style={{ backgroundColor: bgColor }}
            >
                {/* Direction indicator */}
                {isActive && !tile && (
                    <div className="absolute inset-0 flex items-center justify-center text-amber-700 pointer-events-none">
                        {curseur.direction === 'H' ? <ArrowRight className="w-[62%] h-[62%]" strokeWidth={2.5} /> : <ArrowDown className="w-[62%] h-[62%]" strokeWidth={2.5} />}
                    </div>
                )}

                {/* Bonus label — minimal */}
                {!tile && !isActive && bonusKey && (
                    <span className={clsx(
                        "text-[1.7cqw] font-semibold uppercase tracking-wide pointer-events-none leading-none",
                        isCenter ? 'text-[3.6cqw] opacity-60' : 'opacity-50',
                        BONUS_TEXT_COLORS[bonusKey] || 'text-slate-500/50'
                    )}>
                        {isCenter ? '★' : BONUS_LABELS[bonusKey]}
                    </span>
                )}

                {scoreBadge && scoreBadge.row === row && scoreBadge.col === col && (
                    <span
                        data-testid="score-preview"
                        aria-live="polite"
                        aria-label={`${scoreBadge.score} points`}
                        className={clsx(
                            "absolute z-20 pointer-events-none min-w-[4.2cqw] h-[4.2cqw] px-[0.8cqw] rounded-full",
                            "flex items-center justify-center bg-emerald-600 text-white font-black tabular-nums leading-none",
                            "text-[2.7cqw] shadow-md ring-2 ring-white",
                            row === 0 ? "top-[55%]" : "-top-[35%]",
                            col === BOARD_SIZE - 1 ? "-left-[35%]" : "-right-[35%]"
                        )}
                    >
                        {scoreBadge.score}
                    </span>
                )}

                {/* Tile */}
                {tile && (
                    <BoardTile
                        letter={tile.char}
                        isAnchor={!!initialTile}
                        isPlaced={!!placedTile}
                        isSolution={!!solutionTile}
                        draggable={!!placedTile && !solutionTile}
                        onTouchStart={placedTile && !solutionTile && onPlacedTouchStart
                            ? (e) => onPlacedTouchStart(e, placedTile.char, placedTile.rackId)
                            : undefined}
                        onDragStart={placedTile ? (e) => {
                            e.dataTransfer.setData('text/rackId', String(placedTile.rackId));
                            e.dataTransfer.setData('text/char', placedTile.char);
                            e.dataTransfer.setData('text/fromBoard', 'true');
                            e.dataTransfer.setData('text/fromRow', String(row));
                            e.dataTransfer.setData('text/fromCol', String(col));
                        } : undefined}
                    />
                )}
            </div>
        );
    };

    // Grille fluide : elle occupe la largeur disponible au lieu d'être dessinée
    // à taille fixe puis réduite par une transformation CSS. À 375 px, l'ancien
    // `scale-[0.78]` ramenait les cases à 17 px de côté, jetons flous compris.
    return (
        <div
            ref={boardRef}
            tabIndex={0}
            onKeyDown={handleKeyDown}
            className={clsx(
                "outline-none bg-[var(--color-board-gap)] w-full",
                fluid ? "rounded-lg p-[3px] sm:p-1.5" : "rounded-xl p-1 sm:p-2 max-w-[520px]"
            )}
            style={{
                boxShadow: 'var(--box-shadow-board)',
                border: '2px solid var(--color-board-border)'
            }}
        >
            <div
                className="grid gap-[1px] sm:gap-[1.5px] rounded-lg overflow-hidden aspect-square"
                style={{
                    gridTemplateColumns: `repeat(${BOARD_SIZE}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${BOARD_SIZE}, minmax(0, 1fr))`,
                    // Conteneur de requete : les jetons dimensionnent leur texte
                    // en `cqw`, c'est-a-dire relativement a cette largeur.
                    containerType: 'inline-size',
                }}
            >
                {Array.from({ length: BOARD_SIZE * BOARD_SIZE }).map((_, i) => {
                    const row = Math.floor(i / BOARD_SIZE);
                    const col = i % BOARD_SIZE;
                    return renderCell(row, col);
                })}
            </div>
        </div>
    );
};
