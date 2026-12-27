import React from 'react';
import { Share } from 'lucide-react';
import { GESTES, type Installation } from '../../services/installation';

/** Les gestes d'installation, quand le navigateur ne laisse pas le site le faire. */
export const Gestes: React.FC<{ installation: Installation }> = ({ installation }) => (
    <ol className="space-y-2 text-sm text-slate-600" data-testid="appli-gestes">
        {(GESTES[installation] ?? []).map((geste, i) => (
            <li key={geste} className="flex gap-2.5">
                <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800">{i + 1}</span>
                <span>
                    {geste}
                    {installation === 'ios' && i === 0 && <Share aria-hidden className="ml-1 inline h-4 w-4 align-text-bottom text-blue-600" />}
                </span>
            </li>
        ))}
    </ol>
);
