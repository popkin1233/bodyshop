import { motion, useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';

type Tag = 'div' | 'h1' | 'h2' | 'p' | 'span';

/** Мягкое появление заголовка: строка «выезжает» из-под маски. Только для заголовков. */
export function Reveal({ as = 'div', children, className, delay = 0, id }: { as?: Tag; children: ReactNode; className?: string; delay?: number; id?: string }) {
  const reduce = useReducedMotion();
  const M = motion[as];
  if (reduce) return <M className={className} id={id}>{children}</M>;
  return (
    <M
      id={id}
      className={className}
      initial={{ opacity: 0, y: 28, clipPath: 'inset(0 0 100% 0)' }}
      whileInView={{ opacity: 1, y: 0, clipPath: 'inset(0 0 -20% 0)' }}
      viewport={{ once: true, margin: '0px 0px -12% 0px' }}
      transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1], delay }}
    >
      {children}
    </M>
  );
}
