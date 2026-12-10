import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { site } from './brand/site.ts';
import { schedule } from './brand/schedule.ts';

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Подставляет в index.html название, SEO и данные для поисковиков из brand/site.ts */
function brandHtml(): Plugin {
  const days = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  const pad = (h: number) => `${String(h).padStart(2, '0')}:00`;
  const openingHours = Object.entries(schedule.hours)
    .filter(([, h]) => h)
    .map(([d, h]) => `${days[Number(d)]} ${pad(h!.from)}-${pad(h!.to)}`);
  const jsonld = {
    '@context': 'https://schema.org',
    '@type': site.seo.schemaType,
    name: site.brand.name,
    description: site.seo.description,
    telephone: site.demo ? undefined : site.contacts.phone,
    address: { '@type': 'PostalAddress', addressLocality: site.city, streetAddress: site.seo.streetAddress },
    openingHours,
  };
  const vars: Record<string, string> = {
    BRAND_TITLE: esc(site.seo.title),
    BRAND_DESCRIPTION: esc(site.seo.description),
    BRAND_THEME_COLOR: esc(site.seo.themeColor),
    BRAND_SHARE_TITLE: esc(site.seo.shareTitle),
    BRAND_SHARE_DESCRIPTION: esc(site.seo.shareDescription),
    BRAND_JSONLD: JSON.stringify(jsonld).replace(/</g, '\\u003c'),
  };
  return {
    name: 'brand-html',
    transformIndexHtml: { order: 'pre', handler: (html) => html.replace(/%(BRAND_[A-Z_]+)%/g, (m, k) => vars[k] ?? m) },
  };
}

/** Предзагрузка кириллических шрифтов первого экрана — без «прыжка» заголовка */
function preloadFonts(): Plugin {
  return {
    name: 'preload-fonts',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html;
        const tags = Object.keys(ctx.bundle)
          .filter((f) => /(geologica-cyrillic-shrp|onest-cyrillic-wght)-normal.*\.woff2$/.test(f))
          .map((f) => ({
            tag: 'link',
            attrs: { rel: 'preload', href: `./${f}`, as: 'font', type: 'font/woff2', crossorigin: '' },
            injectTo: 'head' as const,
          }));
        return { html, tags };
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), brandHtml(), preloadFonts()],
  base: './',
  resolve: { alias: { '@brand': fileURLToPath(new URL('./brand', import.meta.url)) } },
  build: { target: 'es2022' },
});
