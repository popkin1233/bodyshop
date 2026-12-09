import { site } from '../../content/site';

/** Временный знак: стилизованный профиль кузова + текстовый бренд */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden className="flex-none">
        <rect x="0.5" y="0.5" width="33" height="33" fill="none" stroke="var(--color-line-2)" />
        <path d="M7 23 L13.5 10.5 H27 L20.5 23 Z" fill="none" stroke="var(--color-gold)" strokeWidth="1.6" />
        <path d="M11.5 23 L15.6 15 H22" fill="none" stroke="var(--color-red)" strokeWidth="2.2" />
      </svg>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="h3 text-[17px] tracking-[-0.01em]">{site.brand.name}</span>
          <span className="label mt-1.5 text-[9.5px]">{site.brand.tagline}</span>
        </span>
      )}
    </span>
  );
}
