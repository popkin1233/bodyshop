import { ArrowRight } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { heroFacts } from '@brand/advantages';
import { site } from '@brand/site';
import { scrollToId } from '../lib/scroll';
import { Picture } from './ui/Picture';

const ease = [0.16, 1, 0.3, 1] as const;

export function Hero() {
  const reduce = useReducedMotion();
  const line = (i: number) =>
    reduce
      ? {}
      : {
          initial: { y: '105%' },
          animate: { y: '0%' },
          transition: { duration: 1.1, ease, delay: 0.15 + i * 0.09 },
        };
  const fade = (d: number) =>
    reduce ? {} : { initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9, ease, delay: d } };

  return (
    <section id="top" aria-labelledby="hero-title" className="relative isolate flex min-h-[100svh] flex-col overflow-hidden grain">
      {/* Фото */}
      <motion.div
        className="absolute inset-0 -z-10"
        initial={reduce ? false : { scale: 1.08 }}
        animate={{ scale: 1 }}
        transition={{ duration: 2.2, ease }}
      >
        <Picture name="hero" priority sizes="100vw" className="block h-full w-full" imgClassName="h-full w-full object-cover object-[80%_50%] md:object-[68%_50%]" />
      </motion.div>
      <div
        aria-hidden
        className="absolute inset-0 -z-10"
        style={{
          background:
            'linear-gradient(90deg, color-mix(in srgb, var(--color-bg) 94%, transparent) 0%, color-mix(in srgb, var(--color-bg) 78%, transparent) 38%, color-mix(in srgb, var(--color-bg) 20%, transparent) 72%, color-mix(in srgb, var(--color-bg) 35%, transparent) 100%), linear-gradient(0deg, var(--color-bg) 0%, color-mix(in srgb, var(--color-bg) 0%, transparent) 32%)',
        }}
      />
      {/* Красный отсвет фонаря — единственный «цветной» акцент первого экрана */}
      <div aria-hidden className="absolute -z-10 right-[8%] top-[46%] h-[40vh] w-[40vw] rounded-full bg-red/20 blur-[120px]" />

      <div className="wrap flex flex-1 flex-col justify-end pt-[calc(var(--header-h)+48px)] pb-10 md:pb-14">
        <motion.div {...fade(0.05)} className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="label label-gold">Лист 01</span>
          <span className="h-px w-8 bg-line-2" aria-hidden />
          <span className="label text-ink-2">Кузов · Сварка · Покраска · {site.city}</span>
        </motion.div>

        <h1 id="hero-title" className="display max-w-[15ch] text-[clamp(2.7rem,7.2vw,7.4rem)]">
          {['Ремонт,', 'после которого', 'не видно ремонта'].map((t, i) => (
            <span key={t} className="block overflow-hidden pb-[0.06em]">
              <motion.span className="block" {...line(i)}>
                {i === 2 ? (
                  <>
                    {t}
                    <span className="text-red">.</span>
                  </>
                ) : (
                  t
                )}
              </motion.span>
            </span>
          ))}
        </h1>

        <div className="mt-10 grid gap-10 lg:grid-cols-12 lg:items-end">
          <motion.div {...fade(0.55)} className="lg:col-span-6 xl:col-span-5">
            <p className="max-w-[44ch] text-[17px] leading-relaxed text-ink-2 md:text-lg">
              Кузовной ремонт, сварка и покраска в одном цехе. Возвращаем геометрию, металл и&nbsp;цвет — так, чтобы
              автомобиль выглядел как с завода.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a href="#booking" onClick={(e) => (e.preventDefault(), scrollToId('booking'))} className="btn btn-primary">
                Записаться на диагностику <ArrowRight size={18} strokeWidth={1.75} />
              </a>
              <a href="#works" onClick={(e) => (e.preventDefault(), scrollToId('works'))} className="btn btn-ghost">
                Посмотреть наши работы
              </a>
            </div>
          </motion.div>

          <motion.div {...fade(0.75)} className="max-w-[640px] lg:col-span-6 lg:col-start-7 lg:max-w-none">
          <dl className="grid grid-cols-3 border-t border-line-2">
            {heroFacts.map((f, i) => (
              <div key={f.label} className={`pt-5 ${i > 0 ? 'border-l border-line pl-4 sm:pl-6' : 'pr-4'}`}>
                <dt className="sr-only">{f.label}</dt>
                <dd>
                  <span className="num text-[clamp(1.9rem,3.4vw,3rem)] font-medium leading-none text-ink">{f.value}</span>
                  <span className="ml-1.5 text-[13px] text-ink-2">{f.unit}</span>
                  <span className="mt-2 block text-[13px] leading-snug text-ink-3">{f.label}</span>
                </dd>
              </div>
            ))}
          </dl>
            {site.demo && (
              <p className="mt-4">
                <span className="demo-tag">Демо-значения</span>
              </p>
            )}
          </motion.div>
        </div>
      </div>
    </section>
  );
}
