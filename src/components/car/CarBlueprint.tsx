import { ArrowRight, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { kindWorks, partById, type Part } from '../../content/parts';
import { site } from '../../content/site';
import { fromRub } from '../../lib/format';
import { requestBooking } from '../../lib/intent';
import { lockScroll } from '../../lib/scroll';
import { SectionHead } from '../ui/SectionHead';
import {
  SIDE_VB, TOP_VB, sideBody, sideParts, sideRightMap, sideWheels,
  topBody, topCenter, topLeftMap, topRight, topWheels, type Shape,
} from './geometry';

type View = 'left' | 'top' | 'right';
const VIEWS: { id: View; label: string }[] = [
  { id: 'left', label: 'Левый борт' },
  { id: 'top', label: 'Сверху' },
  { id: 'right', label: 'Правый борт' },
];

/** Какие детали видны в каждом ракурсе — для списка-подсказки на мобильном */
const viewParts: Record<View, string[]> = {
  left: sideParts.map((s) => s.part),
  right: sideParts.map((s) => sideRightMap[s.part] ?? s.part),
  top: [...topCenter, ...topRight].map((s) => s.part).concat(topRight.map((s) => topLeftMap[s.part])),
};

const ease = [0.16, 1, 0.3, 1] as const;

export function CarBlueprint() {
  const [view, setView] = useState<View>('left');
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setIsDesktop(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const sheetOpen = !isDesktop && !!selected;
  useEffect(() => {
    lockScroll(sheetOpen);
    return () => lockScroll(false);
  }, [sheetOpen]);

  const part = selected ? partById[selected] : null;
  const hoverPart = hover ? partById[hover] : null;
  const visible = useMemo(() => viewParts[view], [view]);

  const select = (id: string) => setSelected((cur) => (cur === id ? null : id));

  return (
    <section id="car" aria-labelledby="car-title" className="relative border-t border-line py-24 md:py-36">
      <div className="wrap">
        <SectionHead
          index="04"
          label="Схема кузова"
          id="car-title"
          title="Покажите, где повреждение"
          aside="Нажмите на деталь — увидите, какие работы с ней возможны и сколько они стоят ориентировочно. Из схемы можно сразу записаться."
        />

        <div className="mt-14 grid grid-cols-1 gap-6 md:mt-20 lg:grid-cols-12 lg:gap-8">
          {/* Чертёж */}
          <div className="min-w-0 lg:col-span-8">
            <div className="relative border border-line-2 bg-surface/60 blueprint-grid">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 md:px-6">
                <div role="tablist" aria-label="Ракурс" className="flex gap-1">
                  {VIEWS.map((v) => (
                    <button
                      key={v.id}
                      role="tab"
                      type="button"
                      aria-selected={view === v.id}
                      onClick={() => setView(v.id)}
                      className={`min-h-11 px-3 text-[13.5px] transition-colors md:px-4 ${
                        view === v.id ? 'bg-ink text-bg' : 'text-ink-2 hover:text-ink'
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
                <p className="label hidden min-h-5 md:block" aria-live="polite">
                  {hoverPart ? (
                    <>
                      <span className="label-gold">{hoverPart.code}</span> · {hoverPart.title}
                    </>
                  ) : (
                    'Наведите на деталь'
                  )}
                </p>
              </div>

              <div className="relative px-2 pb-4 pt-6 md:px-6 md:pb-6 md:pt-10">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={view}
                    initial={{ opacity: 0, x: view === 'right' ? 24 : view === 'left' ? -24 : 0, y: view === 'top' ? 16 : 0 }}
                    animate={{ opacity: 1, x: 0, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.5, ease }}
                  >
                    {view === 'top' ? (
                      <TopView selected={selected} onSelect={select} onHover={setHover} />
                    ) : (
                      <SideView mirrored={view === 'right'} selected={selected} onSelect={select} onHover={setHover} />
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>

              <div className="flex items-center justify-end gap-4 border-t border-line px-4 py-3 sm:justify-between md:px-6">
                <span className="label hidden sm:inline">Седан · масштаб условный</span>
                <span className="flex items-center gap-4">
                  <Legend className="bg-gold-dim border-gold" label="Наведение" />
                  <Legend className="bg-red/30 border-red-hi" label="Выбрано" />
                </span>
              </div>
            </div>

            {/* Список деталей ракурса: для тач-устройств и клавиатуры */}
            <div className="mt-4 lg:hidden">
              <p className="label mb-3">Или выберите из списка</p>
              <ul className="scrollbar-none -mx-[var(--gutter)] flex gap-2 overflow-x-auto px-[var(--gutter)] pb-1">
                {visible.map((id) => (
                  <li key={id} className="flex-none">
                    <button
                      type="button"
                      onClick={() => select(id)}
                      aria-pressed={selected === id}
                      className={`min-h-11 border px-4 text-[14px] transition-colors ${
                        selected === id ? 'border-red bg-red/20 text-ink' : 'border-line-2 text-ink-2'
                      }`}
                    >
                      {partById[id].title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Панель детали (десктоп) */}
          <aside className="hidden lg:col-span-4 lg:block" aria-live="polite">
            <div className="sticky top-[calc(var(--header-h)+32px)] border border-line-2 bg-surface/60">
              <AnimatePresence mode="wait" initial={false}>
                {part ? (
                  <motion.div key={part.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease }}>
                    <PartInfo part={part} onClose={() => setSelected(null)} />
                  </motion.div>
                ) : (
                  <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-8">
                    <EmptyPanel onPick={select} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </aside>
        </div>
      </div>

      {/* Нижняя шторка (мобильный) */}
      <AnimatePresence>
        {sheetOpen && part && (
          <>
            <motion.div
              className="fixed inset-0 z-[60] bg-bg/70 backdrop-blur-sm lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelected(null)}
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={part.title}
              className="fixed inset-x-0 bottom-0 z-[61] max-h-[85dvh] overflow-y-auto border-t border-line-2 bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.5, ease }}
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_, i) => i.offset.y > 120 && setSelected(null)}
            >
              <div className="mx-auto mt-3 h-1 w-10 bg-line-2" aria-hidden />
              <PartInfo part={part} onClose={() => setSelected(null)} />
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </section>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className={`h-2.5 w-2.5 border ${className}`} aria-hidden />
      <span className="label">{label}</span>
    </span>
  );
}

function EmptyPanel({ onPick }: { onPick: (id: string) => void }) {
  const popular = ['bumper-front', 'fender-fl', 'door-fl', 'hood', 'bumper-rear', 'windshield'];
  return (
    <div>
      <span className="label label-gold">Деталь не выбрана</span>
      <p className="h3 mt-4 text-[26px]">Выберите элемент кузова на&nbsp;схеме</p>
      <p className="mt-4 text-[15px] leading-relaxed text-ink-2">
        Переключайте ракурсы: левый и правый борт, вид сверху. Часто обращаются с этими деталями:
      </p>
      <ul className="mt-6 border-t border-line">
        {popular.map((id) => (
          <li key={id} className="border-b border-line">
            <button type="button" onClick={() => onPick(id)} className="group flex w-full items-center justify-between py-3.5 text-left text-[15px]">
              <span className="flex items-baseline gap-4">
                <span className="label num w-12">{partById[id].code}</span>
                <span className="text-ink-2 transition-colors group-hover:text-ink">{partById[id].title}</span>
              </span>
              <ArrowRight size={16} strokeWidth={1.5} className="text-ink-3 transition-[transform,color] group-hover:translate-x-1 group-hover:text-gold" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PartInfo({ part, onClose }: { part: Part; onClose: () => void }) {
  const works = kindWorks[part.kind];
  const serviceId = part.kind === 'glass' ? 'glass' : 'body';
  return (
    <div className="p-6 md:p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <span className="label label-gold num">{part.code}</span>
          <h3 className="h3 mt-3 text-[28px]">{part.title}</h3>
        </div>
        <button type="button" onClick={onClose} aria-label="Снять выбор" className="grid h-11 w-11 flex-none place-items-center border border-line-2 transition-colors hover:border-gold">
          <X size={18} strokeWidth={1.5} />
        </button>
      </div>
      {part.note && <p className="mt-4 text-[14px] leading-relaxed text-ink-2">{part.note}</p>}

      <p className="label mt-8 flex items-center gap-3">
        Возможные работы {site.demo && <span className="demo-tag">примерно</span>}
      </p>
      <ul className="mt-3 border-t border-line">
        {works.map((w) => (
          <li key={w.name} className="flex items-baseline gap-3 border-b border-line py-3 text-[15px]">
            <span>{w.name}</span>
            <span aria-hidden className="mb-1 h-px min-w-4 flex-1 border-b border-dotted border-line-2" />
            <span className="num whitespace-nowrap">{fromRub(w.price)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[13px] leading-relaxed text-ink-3">Точную стоимость назовём после осмотра — он бесплатный.</p>
      <button
        type="button"
        className="btn btn-primary mt-6 w-full"
        onClick={() => {
          onClose();
          requestBooking({ serviceId, partId: part.id });
        }}
      >
        Записаться с этой деталью <ArrowRight size={18} strokeWidth={1.75} />
      </button>
    </div>
  );
}

/* ───────────── SVG ───────────── */

type ViewProps = { selected: string | null; onSelect: (id: string) => void; onHover: (id: string | null) => void };

function PartPath({ shape, id, selected, onSelect, onHover }: { shape: Shape; id: string } & ViewProps) {
  const p = partById[id];
  return (
    <path
      d={shape.d}
      data-part={id}
      data-kind={p.kind}
      className="car-part"
      role="button"
      tabIndex={0}
      aria-label={p.title}
      aria-pressed={selected === id}
      onClick={() => onSelect(id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(id);
        }
      }}
      onPointerEnter={() => onHover(id)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(id)}
      onBlur={() => onHover(null)}
    />
  );
}

/** Выноска с кодом выбранной детали — как на чертеже */
function Callout({ svgRef, selected, w, top = 28 }: { svgRef: React.RefObject<SVGSVGElement | null>; selected: string | null; w: number; top?: number }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    if (!selected || !svgRef.current) return setPos(null);
    const el = svgRef.current.querySelector<SVGGraphicsElement>(`[data-part="${selected}"]`);
    if (!el) return setPos(null);
    const b = el.getBBox();
    const m = el.getCTM();
    const root = svgRef.current.getCTM();
    if (!m || !root) return setPos(null);
    const rel = root.inverse().multiply(m);
    const pt = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(rel);
    setPos({ x: pt.x, y: pt.y });
  }, [selected, svgRef]);
  if (!pos || !selected) return null;
  const p = partById[selected];
  const right = pos.x < w / 2;
  const tx = right ? pos.x + 60 : pos.x - 60;
  const ty = top;
  return (
    <g className="pointer-events-none" aria-hidden>
      <circle cx={pos.x} cy={pos.y} r={5} fill="var(--color-red)" />
      <circle cx={pos.x} cy={pos.y} r={12} fill="none" stroke="var(--color-red)" strokeWidth={1} className="car-pulse" />
      <path d={`M${pos.x},${pos.y} L${tx},${ty} L${right ? tx + 26 : tx - 26},${ty}`} fill="none" stroke="var(--color-gold)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <text x={right ? tx + 32 : tx - 32} y={ty + 4} textAnchor={right ? 'start' : 'end'} className="car-callout">
        {p.code} · {p.title}
      </text>
    </g>
  );
}

function SideView({ mirrored, ...props }: ViewProps & { mirrored: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  const { w, h } = SIDE_VB;
  const flip = mirrored ? `translate(${w},0) scale(-1,1)` : undefined;
  return (
    <svg ref={ref} viewBox={`16 30 ${w - 32} ${h - 30 + 8}`} className="block h-auto w-full select-none" role="group" aria-label={mirrored ? 'Правый борт' : 'Левый борт'}>
      {/* Центр и размерная линия */}
      <g className="car-dim" aria-hidden>
        <line x1={40} x2={962} y1={360} y2={360} />
        <line x1={40} x2={40} y1={352} y2={368} />
        <line x1={962} x2={962} y1={352} y2={368} />
        <line x1={232} x2={232} y1={240} y2={368} strokeDasharray="3 5" />
        <line x1={770} x2={770} y1={240} y2={368} strokeDasharray="3 5" />
        <text x={501} y={354} textAnchor="middle">4 690</text>
        <text x={501} y={378} textAnchor="middle" className="car-dim-sub">база 2 851</text>
      </g>
      <g transform={flip}>
        <path d={sideBody} className="car-body" aria-hidden />
        {sideParts.map((s) => {
          const id = mirrored ? sideRightMap[s.part] ?? s.part : s.part;
          return <PartPath key={id} shape={s} id={id} {...props} />;
        })}
        {/* Зеркало и ручки — декор */}
        <path d="M372,184 L392,172 L404,174 L398,188 Z" className="car-detail" aria-hidden />
        <line x1={470} x2={500} y1={214} y2={214} className="car-detail-line" aria-hidden />
        <line x1={640} x2={670} y1={212} y2={212} className="car-detail-line" aria-hidden />
        {sideWheels.map((wh) => (
          <Wheel key={wh.cx} {...wh} />
        ))}
      </g>
      <Callout svgRef={ref} selected={props.selected} w={w} top={58} />
    </svg>
  );
}

function Wheel({ cx, cy }: { cx: number; cy: number }) {
  return (
    <g aria-hidden className="pointer-events-none">
      <circle cx={cx} cy={cy} r={58} className="car-tire" />
      <circle cx={cx} cy={cy} r={40} className="car-rim" />
      {Array.from({ length: 5 }).map((_, i) => {
        const a = (i * 72 - 90) * (Math.PI / 180);
        return <line key={i} x1={cx + Math.cos(a) * 10} y1={cy + Math.sin(a) * 10} x2={cx + Math.cos(a) * 38} y2={cy + Math.sin(a) * 38} className="car-rim" />;
      })}
      <circle cx={cx} cy={cy} r={8} className="car-rim" />
    </g>
  );
}

function TopView(props: ViewProps) {
  const ref = useRef<SVGSVGElement>(null);
  const { w, h } = TOP_VB;
  return (
    <svg ref={ref} viewBox={`-30 -10 ${w + 30} ${h + 20}`} className="block h-auto w-full select-none" role="group" aria-label="Вид сверху">
      <g className="car-dim" aria-hidden>
        <line x1={-10} x2={-10} y1={62} y2={358} />
        <line x1={-18} x2={-2} y1={62} y2={62} />
        <line x1={-18} x2={-2} y1={358} y2={358} />
        <text x={-16} y={210} textAnchor="middle" transform="rotate(-90 -16 210)">1 820</text>
        <line x1={20} x2={980} y1={210} y2={210} strokeDasharray="10 6 2 6" />
      </g>
      {/* Колёса под кузовом */}
      {topWheels.map((wh) => (
        <g key={wh.x} aria-hidden>
          <rect x={wh.x} y={50} width={wh.w} height={22} className="car-tire" />
          <rect x={wh.x} y={348} width={wh.w} height={22} className="car-tire" />
        </g>
      ))}
      <path d={topBody} className="car-body" aria-hidden />
      {topCenter.map((s) => (
        <PartPath key={s.part} shape={s} id={s.part} {...props} />
      ))}
      {topRight.map((s) => (
        <PartPath key={s.part} shape={s} id={s.part} {...props} />
      ))}
      <g transform={`translate(0,${h}) scale(1,-1)`}>
        {topRight.map((s) => (
          <PartPath key={topLeftMap[s.part]} shape={s} id={topLeftMap[s.part]} {...props} />
        ))}
      </g>
      {/* Зеркала */}
      <path d="M346,62 L360,44 L380,44 L376,62 Z" className="car-detail" aria-hidden />
      <path d="M346,358 L360,376 L380,376 L376,358 Z" className="car-detail" aria-hidden />
      <text x={70} y={214} className="car-dim-sub pointer-events-none" aria-hidden textAnchor="middle" transform="rotate(-90 70 210)">
        ПЕРЕД
      </text>
      <Callout svgRef={ref} selected={props.selected} w={w} />
    </svg>
  );
}

