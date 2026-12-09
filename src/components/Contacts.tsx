import { ArrowUpRight, MapPin, Phone, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { site } from '../content/site';
import { SectionHead } from './ui/SectionHead';

function WhatsAppIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="M12 2a10 10 0 0 0-8.66 15l-1.3 4.76 4.88-1.28A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.18-1.15l-.3-.18-2.9.76.78-2.82-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.14c-.25-.12-1.46-.72-1.69-.8-.22-.08-.39-.12-.55.12-.16.25-.63.8-.78.97-.14.16-.29.18-.53.06a6.7 6.7 0 0 1-3.32-2.9c-.25-.43.25-.4.72-1.33.08-.16.04-.3-.02-.42-.06-.12-.55-1.33-.76-1.82-.2-.48-.4-.41-.55-.42h-.47a.9.9 0 0 0-.65.3 2.74 2.74 0 0 0-.86 2.04 4.77 4.77 0 0 0 1 2.53 10.9 10.9 0 0 0 4.17 3.68c1.55.67 2.16.73 2.94.61.47-.07 1.46-.6 1.66-1.17.2-.58.2-1.07.15-1.17-.06-.1-.22-.16-.47-.28Z" />
    </svg>
  );
}

export function Contacts() {
  const c = site.contacts;
  const [mapReady, setMapReady] = useState(false);
  const [mapOn, setMapOn] = useState(false);
  const mapBox = useRef<HTMLDivElement>(null);
  const mapStart = useRef(0);

  /* Карту подгружаем, когда блок рядом с экраном. Если она не открылась за 10 с
     (сеть без доступа к Яндексу) — остаётся подложка с адресом и ссылкой. */
  useEffect(() => {
    const el = mapBox.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        mapStart.current = performance.now();
        setMapOn(true);
        io.disconnect();
      }
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const mapSrc = `https://yandex.ru/map-widget/v1/?ll=${c.map.lon}%2C${c.map.lat}&z=${c.map.zoom}&pt=${c.map.lon}%2C${c.map.lat}%2Cpm2rdm`;
  const mapLink = `https://yandex.ru/maps/?ll=${c.map.lon}%2C${c.map.lat}&z=${c.map.zoom}&pt=${c.map.lon}%2C${c.map.lat}`;

  return (
    <section id="contacts" aria-labelledby="contacts-title" className="relative border-t border-line bg-bg-2 py-24 md:py-36">
      <div className="wrap">
        <SectionHead
          index="08"
          label="Контакты"
          id="contacts-title"
          title="Приезжайте на осмотр"
          aside={
            <>
              Осмотр и смета — бесплатно. Можно без записи, но с записью не придётся ждать.
              {site.demo && (
                <span className="mt-4 block">
                  <span className="demo-tag">Контакты — демо-данные</span>
                </span>
              )}
            </>
          }
        />

        <div className="mt-16 grid gap-12 md:mt-20 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <a href={c.phoneHref} className="group block">
              <span className="label">Телефон</span>
              <span className="display num mt-3 block whitespace-nowrap text-[clamp(1.7rem,3.3vw,3rem)] transition-colors group-hover:text-gold-hi">{c.phone}</span>
            </a>

            <div className="mt-8 grid gap-2 sm:grid-cols-3">
              <a href={c.phoneHref} className="btn btn-primary btn-sm">
                <Phone size={16} strokeWidth={1.75} /> Позвонить
              </a>
              <a href={c.telegram} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
                <Send size={16} strokeWidth={1.75} /> Telegram
              </a>
              <a href={c.whatsapp} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
                <WhatsAppIcon /> WhatsApp
              </a>
            </div>

            <dl className="mt-12 border-t border-line-2">
              <div className="grid grid-cols-[120px_1fr] gap-4 border-b border-line py-5">
                <dt className="label pt-1">Адрес</dt>
                <dd>
                  <span className="block text-[17px]">{c.address}</span>
                  <span className="mt-1 block text-[14px] text-ink-3">{c.addressNote}</span>
                  <a href={mapLink} target="_blank" rel="noopener noreferrer" className="link-draw mt-3 inline-flex items-center gap-1.5 text-[14px] text-gold">
                    Построить маршрут <ArrowUpRight size={14} />
                  </a>
                </dd>
              </div>
              <div className="grid grid-cols-[120px_1fr] gap-4 border-b border-line py-5">
                <dt className="label pt-1">Режим</dt>
                <dd>
                  <ul className="grid gap-1.5">
                    {c.hours.map((h) => (
                      <li key={h.days} className="flex justify-between gap-4 text-[16px]">
                        <span className="text-ink-2">{h.days}</span>
                        <span className={`num ${h.time === 'выходной' ? 'text-ink-3' : ''}`}>{h.time}</span>
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
              <div className="grid grid-cols-[120px_1fr] gap-4 border-b border-line py-5">
                <dt className="label pt-1">Почта</dt>
                <dd>
                  <a href={`mailto:${c.email}`} className="link-draw text-[16px]">{c.email}</a>
                </dd>
              </div>
            </dl>
          </div>

          <div className="lg:col-span-7">
            <div ref={mapBox} className="relative h-full min-h-[380px] overflow-hidden border border-line-2 bg-surface blueprint-grid lg:min-h-[560px]">
              {/* Подложка, пока карта не загрузилась */}
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center">
                <span className="grid h-14 w-14 place-items-center border border-gold text-gold">
                  <MapPin size={22} strokeWidth={1.5} />
                </span>
                <p className="h3 text-[22px]">{c.address}</p>
                <p className="text-[14px] text-ink-3">{c.addressNote}</p>
                <a href={mapLink} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm mt-2">
                  Открыть в Яндекс Картах <ArrowUpRight size={16} />
                </a>
              </div>
              {mapOn && <iframe
                title={`Карта: ${c.address}`}
                src={mapSrc}
                onLoad={() => performance.now() - mapStart.current < 10_000 && setMapReady(true)}
                className={`map-dark absolute inset-0 h-full w-full border-0 transition-opacity duration-700 ${mapReady ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                referrerPolicy="no-referrer-when-downgrade"
              />}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
