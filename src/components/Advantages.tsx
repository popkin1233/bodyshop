import { advantages } from '../content/advantages';
import { site } from '../content/site';
import { Picture } from './ui/Picture';
import { SectionHead } from './ui/SectionHead';

/** «Паспорт мастерской»: преимущества как техническая спецификация, а не карточки */
export function Advantages() {
  return (
    <section aria-labelledby="adv-title" className="relative py-24 md:py-36">
      <div className="wrap">
        <SectionHead
          index="02"
          label="Паспорт мастерской"
          id="adv-title"
          title={<>Отвечаем за&nbsp;результат, а&nbsp;не&nbsp;за&nbsp;процесс</>}
          aside={
            <>
              Перед началом работ вы получаете смету и дату выдачи. Дальше — без сюрпризов.
              {site.demo && (
                <span className="mt-4 block">
                  <span className="demo-tag">Цифры — демо-значения</span>
                </span>
              )}
            </>
          }
        />

        <div className="mt-16 grid gap-10 md:mt-24 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <div className="photo-zoom relative aspect-[4/5] overflow-hidden lg:sticky lg:top-[calc(var(--header-h)+32px)]">
              <Picture name="taillight" sizes="(min-width:1024px) 33vw, 100vw" className="block h-full" imgClassName="h-full w-full object-cover" />
            </div>
          </div>

          <dl className="lg:col-span-8 border-t border-line-2">
            {advantages.map((a) => (
              <div
                key={a.code}
                className="group grid grid-cols-[48px_1fr] gap-x-4 gap-y-3 border-b border-line py-7 sm:grid-cols-[64px_160px_1fr] md:grid-cols-[72px_200px_1fr_minmax(0,320px)] md:items-baseline md:py-9"
              >
                <dt className="contents">
                  <span className="label label-gold num pt-1">{a.code}</span>
                  <span className="label pt-1 text-ink-2">{a.label}</span>
                </dt>
                <dd className="col-start-2 sm:col-start-3 md:col-start-3">
                  <span className="h3 text-[clamp(2rem,3.6vw,3.25rem)] transition-colors duration-500 group-hover:text-gold-hi">{a.value}</span>
                  {a.unit && <span className="ml-2 text-[15px] text-ink-2">{a.unit}</span>}
                </dd>
                <dd className="col-start-2 text-[15px] leading-relaxed text-ink-2 sm:col-start-3 md:col-start-4">{a.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
