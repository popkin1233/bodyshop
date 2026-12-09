import { Expand } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { works, workCategories, type Work, type WorkCategory } from '../../content/portfolio';
import { site } from '../../content/site';
import { Picture } from '../ui/Picture';
import { SectionHead } from '../ui/SectionHead';
import { BeforeAfter } from './BeforeAfter';
import { Lightbox, type LightboxItem } from './Lightbox';

/** Раскладка фото-сетки: чередуем широкие и узкие кадры, чтобы не было одинаковых карточек */
const spans = ['lg:col-span-7', 'lg:col-span-5', 'lg:col-span-4', 'lg:col-span-4', 'lg:col-span-4', 'lg:col-span-5', 'lg:col-span-7'];
const ratios = ['aspect-[16/10]', 'aspect-[4/3.6]', 'aspect-[4/5]', 'aspect-[4/5]', 'aspect-[4/5]', 'aspect-[4/3.6]', 'aspect-[16/10]'];

export function Portfolio() {
  const [cat, setCat] = useState<WorkCategory | 'all'>('all');
  const [lb, setLb] = useState<number | null>(null);

  const list = useMemo(() => (cat === 'all' ? works : works.filter((w) => w.category.includes(cat))), [cat]);
  const compares = list.filter((w): w is Extract<Work, { kind: 'compare' }> => w.kind === 'compare');
  const photosList = list.filter((w): w is Extract<Work, { kind: 'photo' }> => w.kind === 'photo');
  const lbItems: LightboxItem[] = photosList.map((w) => ({ photo: w.photo, title: w.title, meta: `${w.car} · ${w.tasks}` }));

  return (
    <section id="works" aria-labelledby="works-title" className="relative border-t border-line py-24 md:py-36">
      <div className="wrap">
        <SectionHead
          index="05"
          label="Наши работы"
          id="works-title"
          title="Работа видна только на фото «до»"
          aside={
            <>
              Потяните разделитель, чтобы сравнить состояние автомобиля до и после ремонта.
              {site.demo && (
                <span className="mt-4 block">
                  <span className="demo-tag">Демо-фото · не работы мастерской</span>
                </span>
              )}
            </>
          }
        />

        <div role="tablist" aria-label="Категории работ" className="scrollbar-none -mx-[var(--gutter)] mt-14 flex gap-2 overflow-x-auto px-[var(--gutter)] md:mt-16">
          {workCategories.map((c) => (
            <button
              key={c.id}
              role="tab"
              type="button"
              aria-selected={cat === c.id}
              onClick={() => setCat(c.id)}
              className={`min-h-11 flex-none border px-5 text-[14px] transition-colors ${
                cat === c.id ? 'border-ink bg-ink text-bg' : 'border-line-2 text-ink-2 hover:border-gold hover:text-ink'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <motion.div layout className="mt-8 grid gap-4 md:gap-5 lg:grid-cols-12">
          <AnimatePresence mode="popLayout" initial={false}>
            {compares.map((w) => (
              <motion.figure
                layout
                key={w.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.4 }}
                className="lg:col-span-6"
              >
                <BeforeAfter before={w.before} after={w.after} label={`${w.car}, ${w.title}`} className="aspect-[4/5] sm:aspect-[4/3.4]" />
                <figcaption className="mt-4 flex items-baseline justify-between gap-6">
                  <span>
                    <span className="h3 block text-[19px]">{w.title}</span>
                    <span className="mt-1 block text-[14px] text-ink-2">{w.tasks}</span>
                  </span>
                  <span className="label flex-none">{w.car}</span>
                </figcaption>
              </motion.figure>
            ))}

            {photosList.map((w, i) => (
              <motion.figure
                layout
                key={w.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.4 }}
                className={spans[i % spans.length]}
              >
                <button
                  type="button"
                  onClick={() => setLb(i)}
                  aria-label={`Открыть фото: ${w.title}`}
                  className={`photo-zoom group relative block w-full overflow-hidden bg-surface ${ratios[i % ratios.length]}`}
                >
                  <Picture name={w.photo} sizes="(min-width:1024px) 45vw, 100vw" className="block h-full" imgClassName="h-full w-full object-cover" />
                  <span className="absolute right-4 top-4 grid h-10 w-10 place-items-center bg-bg/70 opacity-0 backdrop-blur transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100">
                    <Expand size={16} strokeWidth={1.5} />
                  </span>
                </button>
                <figcaption className="mt-4 flex items-baseline justify-between gap-6">
                  <span className="h3 text-[17px]">{w.title}</span>
                  <span className="label flex-none">{w.car}</span>
                </figcaption>
              </motion.figure>
            ))}
          </AnimatePresence>
        </motion.div>
      </div>
      <Lightbox items={lbItems} index={lb} onChange={setLb} />
    </section>
  );
}
