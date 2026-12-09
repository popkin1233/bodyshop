import type { ReactNode } from 'react';
import { Reveal } from './Reveal';

type Props = {
  index: string;
  label: string;
  title: ReactNode;
  aside?: ReactNode;
  id?: string;
};

/** Заголовок секции: номер листа, метка, заголовок и пояснение справа */
export function SectionHead({ index, label, title, aside, id }: Props) {
  return (
    <header className="grid gap-6 md:grid-cols-12 md:items-end">
      <div className="md:col-span-7">
        <div className="mb-6 flex items-center gap-4">
          <span className="label label-gold num">{index}</span>
          <span className="h-px w-10 bg-line-2" aria-hidden />
          <span className="label">{label}</span>
        </div>
        <Reveal as="h2" className="h2" id={id}>
          {title}
        </Reveal>
      </div>
      {aside && <div className="text-ink-2 md:col-span-5 md:pb-1 md:pl-10 text-[17px] leading-relaxed max-w-[46ch]">{aside}</div>}
    </header>
  );
}
