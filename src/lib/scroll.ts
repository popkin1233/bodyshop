import Lenis from 'lenis';

let lenis: Lenis | null = null;

export function initSmoothScroll() {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || lenis) return () => {};
  lenis = new Lenis({ duration: 1.1, smoothWheel: true, autoRaf: true });
  return () => {
    lenis?.destroy();
    lenis = null;
  };
}

export function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  // Навигация всегда снимает блокировку (меню, шторка, просмотрщик закрываются)
  lockScroll(false);
  const headerH = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 72;
  if (lenis) lenis.scrollTo(el, { offset: id === 'top' ? 0 : -headerH + 1 });
  else {
    const y = el.getBoundingClientRect().top + window.scrollY - (id === 'top' ? 0 : headerH - 1);
    window.scrollTo({ top: y, behavior: 'auto' });
  }
  history.replaceState(null, '', id === 'top' ? location.pathname : `#${id}`);
}

export function lockScroll(lock: boolean) {
  if (lenis && lock) lenis.stop();
  else if (lenis) lenis.start();
  document.documentElement.style.overflow = lock ? 'hidden' : '';
}
