import { ArrowRight, Plus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { services } from '../content/services';
import { fromRub } from '../lib/format';
import { requestBooking } from '../lib/intent';
import { Picture } from './ui/Picture';
import { SectionHead } from './ui/SectionHead';

const ease = [0.16, 1, 0.3, 1] as const;

/**
 * «Каталог операций»: нумерованный редакционный список.
 * Десктоп — фото справа меняется при наведении; клик раскрывает состав работ.
 * Мобильный — аккордеон с фото внутри.
 */
export function Services() {
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const current = services[active];

  return (
    <section id="services" aria-labelledby="services-title" className="relative border-t border-line bg-bg-2 py-24 md:py-36">
      <div className="wrap">
        <SectionHead
          index="03"
          label="Каталог операций"
          id="services-title"
          title="Десять направлений, один цех"
          aside="Ремонт не расходится по разным подрядчикам: кузов, сварка, покраска и стёкла делаются здесь — и за результат отвечает один мастер-приёмщик."
        />

        <div className="mt-16 grid gap-12 md:mt-20 lg:grid-cols-12">
          <ol className="lg:col-span-7 border-t border-line-2" onMouseLeave={() => open === null && setActive(active)}>
            {services.map((s, i) => {
              const isOpen = open === s.id;
              return (
                <li key={s.id} className="border-b border-line" onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)}>
                  <h3>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={`svc-${s.id}`}
                      onClick={() => {
                        setOpen(isOpen ? null : s.id);
                        setActive(i);
                      }}
                      className="group grid w-full grid-cols-[40px_1fr_auto] items-baseline gap-4 py-6 text-left md:grid-cols-[64px_1fr_auto_auto] md:py-7"
                    >
                      <span className={`label num transition-colors ${active === i ? 'label-gold' : ''}`}>
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span className={`h3 text-[clamp(1.35rem,2.3vw,2rem)] transition-[color,transform] duration-500 ${active === i ? 'text-ink md:translate-x-2' : 'text-ink-2'}`}>
                        {s.title}
                      </span>
                      <span className="hidden num text-[14px] text-ink-3 md:block">{fromRub(s.priceFrom)}</span>
                      <Plus
                        size={20}
                        strokeWidth={1.5}
                        aria-hidden
                        className={`self-center text-ink-3 transition-transform duration-500 group-hover:text-gold ${isOpen ? 'rotate-45 text-gold' : ''}`}
                      />
                    </button>
                  </h3>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        id={`svc-${s.id}`}
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.55, ease }}
                        className="overflow-hidden"
                      >
                        <div className="grid gap-6 pb-8 pl-[56px] md:pl-[80px]">
                          <div className="aspect-[16/10] overflow-hidden lg:hidden">
                            <Picture name={s.photo} sizes="100vw" className="block h-full" imgClassName="h-full w-full object-cover" />
                          </div>
                          <p className="max-w-[52ch] text-[16px] leading-relaxed text-ink-2">{s.lead}</p>
                          <ul className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
                            {s.includes.map((x) => (
                              <li key={x} className="flex items-baseline gap-3 text-[15px]">
                                <span className="h-px w-3 flex-none translate-y-[-4px] bg-gold" aria-hidden />
                                {x}
                              </li>
                            ))}
                          </ul>
                          <div className="flex flex-wrap items-center gap-x-8 gap-y-4 pt-2">
                            <div>
                              <span className="label block">Стоимость</span>
                              <span className="num text-[18px]">{fromRub(s.priceFrom)}</span>
                            </div>
                            <div>
                              <span className="label block">Срок</span>
                              <span className="text-[16px]">{s.term}</span>
                            </div>
                            <button type="button" onClick={() => requestBooking({ serviceId: s.id })} className="btn btn-primary btn-sm ml-auto max-sm:w-full">
                              Записаться <ArrowRight size={16} strokeWidth={1.75} />
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ol>

          {/* Фото-панель (десктоп) */}
          <div className="hidden lg:col-span-5 lg:block" aria-hidden>
            <div className="sticky top-[calc(var(--header-h)+32px)]">
              <div className="relative aspect-[4/5] overflow-hidden bg-surface">
                <AnimatePresence initial={false} mode="popLayout">
                  <motion.div
                    key={current.id}
                    className="absolute inset-0"
                    initial={{ clipPath: 'inset(0 0 100% 0)', scale: 1.06 }}
                    animate={{ clipPath: 'inset(0 0 0% 0)', scale: 1 }}
                    exit={{ opacity: 0.6 }}
                    transition={{ duration: 0.9, ease }}
                  >
                    <Picture name={current.photo} sizes="40vw" className="block h-full" imgClassName="h-full w-full object-cover" />
                  </motion.div>
                </AnimatePresence>
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-bg/90 to-transparent p-6 pt-24">
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="label label-gold num">{current.code}-{String(active + 1).padStart(2, '0')}</span>
                    <span className="label text-ink-2">{current.term}</span>
                  </div>
                  <p className="mt-3 max-w-[40ch] text-[15px] leading-relaxed text-ink">{current.lead}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
