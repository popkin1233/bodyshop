import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { site } from '../content/site';
import { lockScroll, scrollToId } from '../lib/scroll';
import { Logo } from './ui/Logo';

export function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    lockScroll(open);
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const go = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen(false);
    requestAnimationFrame(() => scrollToId(id));
  };

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:bg-ink focus:px-4 focus:py-3 focus:text-bg">
        Перейти к содержанию
      </a>
      <header
        className={`fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,backdrop-filter] duration-500 border-b ${
          scrolled || open ? 'bg-bg/90 backdrop-blur-xl border-line' : 'bg-transparent border-transparent'
        }`}
      >
        <div className="wrap flex h-[var(--header-h)] items-center justify-between gap-6">
          <a href="#top" onClick={go('top')} className="relative z-10">
            <Logo />
          </a>

          <nav aria-label="Основная навигация" className="hidden lg:block">
            <ul className="flex items-center gap-8 text-[14.5px] text-ink-2">
              {site.nav.map((item) => (
                <li key={item.id}>
                  <a href={`#${item.id}`} onClick={go(item.id)} className="link-draw py-2 hover:text-ink">
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex items-center gap-3">
            <a href={site.contacts.phoneHref} className="hidden xl:block num text-[14px] text-ink-2 hover:text-ink transition-colors">
              {site.contacts.phone}
            </a>
            <a href="#booking" onClick={go('booking')} className="btn btn-primary btn-sm hidden sm:inline-flex">
              Записаться
            </a>
            <button
              type="button"
              className="relative z-10 grid h-11 w-11 place-items-center lg:hidden"
              aria-label={open ? 'Закрыть меню' : 'Открыть меню'}
              aria-expanded={open}
              aria-controls="mobile-menu"
              onClick={() => setOpen((v) => !v)}
            >
              <span className="relative block h-3 w-6">
                <span className={`absolute left-0 h-px w-6 bg-ink transition-transform duration-300 ${open ? 'top-1.5 rotate-45' : 'top-0'}`} />
                <span className={`absolute left-0 h-px w-6 bg-ink transition-transform duration-300 ${open ? 'top-1.5 -rotate-45' : 'top-3'}`} />
              </span>
            </button>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {open && (
          <motion.div
            id="mobile-menu"
            role="dialog"
            aria-modal="true"
            aria-label="Меню"
            className="fixed inset-0 z-40 bg-bg pt-[var(--header-h)] lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <nav className="wrap flex h-full flex-col justify-between pb-10 pt-6 overflow-y-auto">
              <ul className="border-t border-line">
                {site.nav.map((item, i) => (
                  <motion.li
                    key={item.id}
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.05 + i * 0.04, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                    className="border-b border-line"
                  >
                    <a href={`#${item.id}`} onClick={go(item.id)} className="flex items-baseline gap-5 py-4">
                      <span className="label label-gold num w-6">{String(i + 1).padStart(2, '0')}</span>
                      <span className="h3 text-[30px]">{item.label}</span>
                    </a>
                  </motion.li>
                ))}
              </ul>
              <div className="mt-10 flex flex-col gap-4">
                <a href="#booking" onClick={go('booking')} className="btn btn-primary w-full">
                  Записаться на осмотр
                </a>
                <a href={site.contacts.phoneHref} className="btn btn-ghost w-full num">
                  {site.contacts.phone}
                </a>
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
