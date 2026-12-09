import { useSyncExternalStore } from 'react';
import { scrollToId } from './scroll';

/**
 * «Намерение записаться»: из схемы автомобиля, услуг или прайса
 * передаём в форму записи выбранную услугу и/или деталь кузова.
 */
export type BookingIntent = { serviceId?: string; partId?: string; note?: string; nonce: number };

let intent: BookingIntent = { nonce: 0 };
const subs = new Set<() => void>();

export function requestBooking(next: Omit<BookingIntent, 'nonce'>) {
  intent = { ...next, nonce: intent.nonce + 1 };
  subs.forEach((fn) => fn());
  scrollToId('booking-form');
}

export function useBookingIntent() {
  return useSyncExternalStore(
    (fn) => (subs.add(fn), () => subs.delete(fn)),
    () => intent,
  );
}
