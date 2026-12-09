import { useCallback, useRef, useState } from 'react';
import type { PhotoKey } from '../../content/media';
import { Picture } from '../ui/Picture';

type Props = { before: PhotoKey; after: PhotoKey; label: string; className?: string };

/** Сравнение «до / после»: перетаскивание, клик, стрелки клавиатуры */
export function BeforeAfter({ before, after, label, className = '' }: Props) {
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const setFromX = useCallback((clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  }, []);

  return (
    <div
      ref={box}
      className={`relative select-none overflow-hidden bg-surface touch-pan-y ${className}`}
      onPointerDown={(e) => {
        dragging.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setFromX(e.clientX);
      }}
      onPointerMove={(e) => dragging.current && setFromX(e.clientX)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
    >
      <Picture name={after} sizes="(min-width:1024px) 50vw, 100vw" draggable={false} className="block h-full" imgClassName="pointer-events-none h-full w-full object-cover" />
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
        <Picture name={before} sizes="(min-width:1024px) 50vw, 100vw" draggable={false} className="block h-full" imgClassName="pointer-events-none h-full w-full object-cover" />
      </div>

      <span className="label pointer-events-none absolute left-4 top-4 bg-bg/70 px-2 py-1 text-ink backdrop-blur" aria-hidden>
        До
      </span>
      <span className="label label-gold pointer-events-none absolute right-4 top-4 bg-bg/70 px-2 py-1 backdrop-blur" aria-hidden>
        После
      </span>

      <div className="pointer-events-none absolute inset-y-0" style={{ left: `${pos}%` }} aria-hidden>
        <div className="absolute inset-y-0 -left-px w-[2px] bg-ink/90" />
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Сравнение до и после: ${label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos)}
        aria-valuetext={`${Math.round(pos)}% — фото «до»`}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') setPos((p) => Math.max(0, p - 5));
          if (e.key === 'ArrowRight') setPos((p) => Math.min(100, p + 5));
          if (e.key === 'Home') setPos(0);
          if (e.key === 'End') setPos(100);
        }}
        className="absolute top-1/2 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize place-items-center rounded-full border border-ink/80 bg-bg/80 backdrop-blur transition-transform hover:scale-105 active:scale-95"
        style={{ left: `${pos}%` }}
      >
        <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden>
          <path d="M6 1 L1 6 L6 11 M16 1 L21 6 L16 11" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </div>
    </div>
  );
}
