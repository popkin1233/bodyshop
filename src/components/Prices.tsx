import { ArrowRight, Plus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { priceGroups, priceNote } from '../content/prices';
import { site } from '../content/site';
import { fromRub, plural, rub } from '../lib/format';
import { requestBooking } from '../lib/intent';
import { SectionHead } from './ui/SectionHead';

const ease = [0.16, 1, 0.3, 1] as const;

/** Прайс-лист как спецификация: группы-аккордеоны, строки с выносной линией */
export function Prices() {
  const [open, setOpen] = useState<Set<string>>(() => new Set([priceGroups[0].id]));
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <section id="prices" aria-labelledby="prices-title" className="relative border-t border-line bg-bg-2 py-24 md:py-36">
      <div className="wrap">
        <SectionHead
          index="06"
          label="Прайс-лист"
          id="prices-title"
          title="Цены без мелкого шрифта"
          aside={
            <>
              {priceNote}
              {site.demo && (
                <span className="mt-4 block">
                  <span className="demo-tag">Примерные цены</span>
                </span>
              )}
            </>
          }
        />

        <div className="mt-16 border-t border-line-2 md:mt-20">
          {priceGroups.map((g) => {
            const isOpen = open.has(g.id);
            const min = Math.min(...g.items.map((i) => i.price));
            return (
              <div key={g.id} className="border-b border-line">
                <h3>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`price-${g.id}`}
                    onClick={() => toggle(g.id)}
                    className="group grid w-full grid-cols-[52px_1fr_auto] items-center gap-4 py-6 text-left md:grid-cols-[96px_1fr_auto_auto_auto] md:gap-8 md:py-8"
                  >
                    <span className="label label-gold num">{g.code}</span>
                    <span className="h3 text-[clamp(1.3rem,2.2vw,1.9rem)] transition-colors group-hover:text-gold-hi">{g.title}</span>
                    <span className="hidden label md:block">
                      {g.items.length} {plural(g.items.length, ['позиция', 'позиции', 'позиций'])}
                    </span>
                    <span className="hidden num text-[15px] text-ink-2 md:block">{fromRub(min)}</span>
                    <span className="grid h-10 w-10 place-items-center border border-line-2 transition-colors group-hover:border-gold">
                      <Plus size={18} strokeWidth={1.5} className={`transition-transform duration-500 ${isOpen ? 'rotate-45 text-gold' : ''}`} aria-hidden />
                    </span>
                  </button>
                </h3>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      id={`price-${g.id}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.55, ease }}
                      className="overflow-hidden"
                    >
                      <ul className="pb-8 md:pl-[128px] md:pr-[72px]">
                        {g.items.map((it) => (
                          <li key={it.name} className="flex items-baseline gap-3 py-3 text-[15.5px] md:text-[16.5px]">
                            <span className="min-w-0">
                              {it.name}
                              {it.unit && <span className="ml-2 text-[13px] text-ink-3">({it.unit})</span>}
                            </span>
                            <span aria-hidden className="mb-1 h-px min-w-6 flex-1 border-b border-dotted border-line-2" />
                            <span className="num whitespace-nowrap text-ink">{it.exact ? rub(it.price) : fromRub(it.price)}</span>
                          </li>
                        ))}
                      </ul>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
          <p className="max-w-[56ch] text-[15px] text-ink-2">
            Не нашли свою работу? Привезите автомобиль на бесплатный осмотр — посчитаем смету за один визит.
          </p>
          <button type="button" className="btn btn-ghost" onClick={() => requestBooking({ serviceId: 'inspection' })}>
            Записаться на осмотр <ArrowRight size={18} strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </section>
  );
}
