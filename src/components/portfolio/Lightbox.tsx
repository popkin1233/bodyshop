import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { PhotoKey } from '../../content/media';
import { lockScroll } from '../../lib/scroll';
import { Picture } from '../ui/Picture';

export type LightboxItem = { photo: PhotoKey; title: string; meta: string };

type Props = { items: LightboxItem[]; index: number | null; onChange: (i: number | null) => void };

export function Lightbox({ items, index, onChange }: Props) {
  const open = index !== null;
  const closeRef = useRef<HTMLButtonElement>(null);
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    lockScroll(open);
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onChange(null);
      if (e.key === 'ArrowRight') onChange(((index ?? 0) + 1) % items.length);
      if (e.key === 'ArrowLeft') onChange(((index ?? 0) - 1 + items.length) % items.length);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus();
    };
  }, [open, index, items.length, onChange]);

  const item = open ? items[index] : null;
  const step = (d: number) => onChange(((index ?? 0) + d + items.length) % items.length);

  return (
    <AnimatePresence>
      {item && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={item.title}
          className="fixed inset-0 z-[70] flex flex-col bg-bg/95 backdrop-blur-md"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            if (touchX.current === null) return;
            const dx = e.changedTouches[0].clientX - touchX.current;
            if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
            touchX.current = null;
          }}
        >
          <div className="wrap flex h-[var(--header-h)] flex-none items-center justify-between">
            <span className="label num">
              <span className="label-gold">{String((index ?? 0) + 1).padStart(2, '0')}</span> / {String(items.length).padStart(2, '0')}
            </span>
            <button ref={closeRef} type="button" onClick={() => onChange(null)} aria-label="Закрыть просмотр" className="grid h-11 w-11 place-items-center border border-line-2 hover:border-gold">
              <X size={18} strokeWidth={1.5} />
            </button>
          </div>
          <div className="relative min-h-0 flex-1 px-[var(--gutter)]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={item.photo}
                className="flex h-full items-center justify-center"
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35 }}
              >
                <Picture name={item.photo} sizes="90vw" className="block max-h-full" imgClassName="max-h-[calc(100dvh-200px)] w-auto max-w-full object-contain" />
              </motion.div>
            </AnimatePresence>
          </div>
          <div className="wrap flex flex-none items-center justify-between gap-6 py-5">
            <div className="min-w-0">
              <p className="h3 truncate text-[18px]">{item.title}</p>
              <p className="mt-1 truncate text-[14px] text-ink-2">{item.meta}</p>
            </div>
            <div className="flex flex-none gap-2">
              <button type="button" onClick={() => step(-1)} aria-label="Предыдущее фото" className="grid h-12 w-12 place-items-center border border-line-2 hover:border-gold">
                <ArrowLeft size={18} strokeWidth={1.5} />
              </button>
              <button type="button" onClick={() => step(1)} aria-label="Следующее фото" className="grid h-12 w-12 place-items-center border border-line-2 hover:border-gold">
                <ArrowRight size={18} strokeWidth={1.5} />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
