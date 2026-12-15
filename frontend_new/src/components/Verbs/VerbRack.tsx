import { useLayoutEffect, useRef, useState } from 'react';

export function VerbRack({ rack }: { rack: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  useLayoutEffect(() => {
    const node = container.current;
    if (!node) return;
    const measure = () => setAvailableWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const compact = availableWidth < 480;
  const gap = compact ? (rack.length >= 8 ? 4 : 6) : 8;
  const maximum = compact ? 36 : 56;
  const count = Math.max(1, rack.length);
  const naturalWidth = count * maximum + (count - 1) * gap;
  const tileWidth = Math.min(maximum, ((availableWidth || naturalWidth) - (count - 1) * gap) / count);
  const tileHeight = compact ? Math.round(tileWidth * 1.22) : 64;
  const fontSize = compact ? Math.max(16, Math.min(24, tileWidth * 0.64)) : Math.min(32, tileWidth * 0.56 + 5);

  return <div ref={container} data-testid="verb-rack" role="group" aria-label={`Lettres du tirage : ${rack.split('').join(', ')}`} className="notranslate mb-4 flex w-full justify-center sm:mb-8" translate="no">
    {/* Grid shares fractional pixels between columns, avoiding a last tile
        wrapping because individually rounded flex widths exceed the row. */}
    <div className="grid w-full" style={{ maxWidth: naturalWidth, gap, gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
      {rack.split('').map((letter, index) => <div
        key={index} aria-hidden="true" data-testid="verb-tile"
        className="notranslate flex min-w-0 select-none items-center justify-center rounded-md border-2 border-[#d2b887] bg-[#f7e6c4] font-black leading-none text-[#4a3520] shadow-sm sm:rounded-xl"
        style={{ height: tileHeight, fontSize }}
      >{letter}</div>)}
    </div>
  </div>;
}
