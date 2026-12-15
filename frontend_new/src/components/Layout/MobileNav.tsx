import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Swords, BarChart2, Compass, Flame, Diamond, Sparkles } from 'lucide-react';
import { clsx } from 'clsx';

export const MobileNav: React.FC = () => {
    const location = useLocation();

    const navItems = [
        { path: '/arena', icon: Compass, label: 'Arena' },
        { path: '/training', icon: Swords, label: 'Train' },
        { path: '/verbs', icon: Flame, label: 'Verbes' },
        { path: '/cheres', icon: Diamond, label: 'Chères' },
        { path: '/scrabbles', icon: Sparkles, label: 'Scrabbles' },
        { path: '/stats', icon: BarChart2, label: 'Stats' },
    ];

    return (
        <div className="md:hidden shrink-0 bg-white/90 backdrop-blur-lg border-t border-slate-200 z-40 px-2 py-2 flex justify-around items-center shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
            {navItems.map((item) => {
                const isActive = location.pathname === item.path || (item.path === '/scrabbles' && location.pathname.startsWith('/scrabbles/'));
                const Icon = item.icon;

                return (
                    <Link
                        key={item.path}
                        to={item.path}
                        className={clsx(
                            "flex flex-col items-center gap-0.5 px-0.5 sm:px-1.5 py-1.5 rounded-xl transition-all duration-200 min-w-0",
                            isActive ? "text-lexis-emerald" : "text-slate-400 hover:text-slate-600"
                        )}
                    >
                        <div className={clsx("p-1 rounded-lg transition-colors", isActive && "bg-lexis-emerald/10")}>
                            <Icon className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-medium truncate">{item.label}</span>
                    </Link>
                );
            })}
        </div>
    );
};
