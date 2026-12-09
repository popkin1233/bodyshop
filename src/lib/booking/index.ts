import { apiAdapter } from './api';
import { demoAdapter } from './demo';

/** Режим задаётся переменной окружения VITE_BOOKING_MODE=api (по умолчанию — демо) */
export const booking = import.meta.env.VITE_BOOKING_MODE === 'api' ? apiAdapter : demoAdapter;

export * from './types';
export * from './time';
