import { photos, type PhotoKey } from '../../content/media';

type Props = {
  name: PhotoKey;
  sizes?: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  alt?: string;
  draggable?: boolean;
};

const WIDTHS = [640, 1280, 2000];

/** Адаптивное фото: AVIF → WebP, три размера, ленивая загрузка */
export function Picture({ name, sizes = '100vw', className, imgClassName, priority, alt, draggable }: Props) {
  const p: { ratio: number; alt: string; focus?: string } = photos[name];
  const set = (ext: string) => WIDTHS.map((w) => `/media/${name}-${w}.${ext} ${w}w`).join(', ');
  return (
    <picture className={className}>
      <source type="image/avif" srcSet={set('avif')} sizes={sizes} />
      <source type="image/webp" srcSet={set('webp')} sizes={sizes} />
      <img
        src={`/media/${name}-1280.webp`}
        alt={alt ?? p.alt}
        width={1280}
        height={Math.round(1280 / p.ratio)}
        loading={priority ? 'eager' : 'lazy'}
        decoding={priority ? 'sync' : 'async'}
        fetchPriority={priority ? 'high' : 'auto'}
        draggable={draggable}
        className={imgClassName}
        style={p.focus ? { objectPosition: p.focus } : undefined}
      />
    </picture>
  );
}
