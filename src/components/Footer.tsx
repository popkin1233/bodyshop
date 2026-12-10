import { ArrowUp } from 'lucide-react';
import { photoCredit } from '@brand/media';
import { site } from '@brand/site';
import { scrollToId } from '../lib/scroll';
import { Logo } from './ui/Logo';

export function Footer() {
  const go = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    scrollToId(id);
  };
  return (
    <footer className="relative overflow-hidden border-t border-line pt-20 pb-10">
      <div className="wrap">
        <div className="grid gap-12 md:grid-cols-12">
          <div className="md:col-span-5">
            <Logo />
            <p className="mt-6 max-w-[38ch] text-[15px] leading-relaxed text-ink-2">
              Кузовной ремонт, сварка, покраска, замена стёкол и установка обвеса. {site.city}.
            </p>
            <a href="#booking" onClick={go('booking')} className="btn btn-primary btn-sm mt-8">
              Записаться на осмотр
            </a>
          </div>

          <nav aria-label="Разделы" className="md:col-span-2">
            <p className="label mb-5">Разделы</p>
            <ul className="grid gap-3 text-[15px]">
              {site.nav.map((n) => (
                <li key={n.id}>
                  <a href={`#${n.id}`} onClick={go(n.id)} className="link-draw text-ink-2 hover:text-ink">
                    {n.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="md:col-span-3">
            <p className="label mb-5">Связь</p>
            <ul className="grid gap-3 text-[15px]">
              <li><a href={site.contacts.phoneHref} className="link-draw num">{site.contacts.phone}</a></li>
              <li><a href={`mailto:${site.contacts.email}`} className="link-draw text-ink-2 hover:text-ink">{site.contacts.email}</a></li>
              <li className="text-ink-2">{site.contacts.address}</li>
            </ul>
          </div>

          <div className="md:col-span-2">
            <p className="label mb-5">Соцсети</p>
            <ul className="grid gap-3 text-[15px]">
              {site.socials.map((s) => (
                <li key={s.label}>
                  <a href={s.href} target="_blank" rel="noopener noreferrer" className="link-draw text-ink-2 hover:text-ink">
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Типографический момент: название на всю ширину */}
        <p aria-hidden className="display mt-20 select-none whitespace-nowrap text-[clamp(3rem,13.2vw,12.5rem)] leading-[0.8] text-transparent [-webkit-text-stroke:1px_color-mix(in_srgb,var(--color-ink)_16%,transparent)]">
          {site.brand.name}
        </p>

        <div className="mt-10 flex flex-col gap-4 border-t border-line pt-6 text-[13px] text-ink-3 md:flex-row md:items-center md:justify-between">
          <p>© {new Date().getFullYear()} {site.brand.name}. Демонстрационный сайт.</p>
          <p className="md:text-center">{photoCredit}</p>
          <div className="flex items-center gap-6">
            <a href="privacy.html" className="link-draw hover:text-ink">Политика конфиденциальности</a>
            <a href="#top" onClick={go('top')} aria-label="Наверх" className="grid h-11 w-11 place-items-center border border-line-2 text-ink transition-colors hover:border-gold">
              <ArrowUp size={16} strokeWidth={1.5} />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
