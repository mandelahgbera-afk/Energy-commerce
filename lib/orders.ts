// Words and links shared by the orders board, the rider's screen and the tracking page.
import { friendly } from '@/lib/errors';
import { formatNaira } from '@/lib/money';

export type Stage = 'placed' | 'approval' | 'paid' | 'on_the_way' | 'delivered' | 'cancelled';
export const stageWords: Record<Stage, string> = {
  placed: 'Waiting for money', approval: 'Waiting for the owner', paid: 'Paid, ready to go', on_the_way: 'On the way', delivered: 'Delivered', cancelled: 'Cancelled',
};
export const timeWords: Record<string, string> = { morning: 'morning, 9 to 12', afternoon: 'afternoon, 12 to 4', evening: 'evening, 4 to 7' };

export const dayWords = (iso: string, time?: string | null) =>
  `${new Date(`${iso}T12:00:00`).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' })}${time ? `, ${time}` : ''}`;
export const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
export const localPhone = (p: string) => (p.startsWith('234') ? `0${p.slice(3)}` : p);
export const today = () => new Date(Date.now() + 3600000).toISOString().slice(0, 10); // Lagos is UTC+1 all year.

export const trackUrl = (token: string) => `${window.location.origin}/track?r=${token}`;
// WhatsApp click-to-chat, which staff tap and send themselves (owner's decision, 1 Nov 2026: no WhatsApp API).
export const waLink = (phone234: string, text: string) => `https://wa.me/${phone234}?text=${encodeURIComponent(text)}`;
export const trackMessage = (o: { name?: string | null; invoice?: string | null; token: string; day?: string | null; time?: string | null; out?: boolean; shop?: string | null }) => {
  const order = `Your order${o.invoice ? ` ${o.invoice}` : ''}`;
  return `Hello${o.name ? ` ${o.name.split(' ')[0]}` : ''}, this is ${o.shop || 'the shop'}.`
    + (o.out ? ` ${order} is on the way.` : o.day ? ` ${order} is booked for delivery on ${dayWords(o.day, o.time)}.` : '')
    // Pin and code only mean something once a delivery is booked; a pickup order just gets its page.
    + ` Follow your order here${o.out || o.day ? '. Drop your pin so the rider finds you, and give the rider the 4-digit code on the page when they arrive' : ''}: ${trackUrl(o.token)}`;
};

// A new person's one-time link to choose their password (staff_links). Sent by WhatsApp, never by email.
export const joinUrl = (code: string) => `${window.location.origin}/join?c=${code}`;
export const joinMessage = (name: string, shop: string | null, code: string) =>
  `Hello ${name.trim().split(' ')[0]}, this is ${shop || 'the shop'}. Open this link to choose your password and sign in: ${joinUrl(code)} It works once and runs out in 3 days.`;
export const vehicleWords: Record<string, string> = { motorbike: 'Motorbike', tricycle: 'Tricycle (keke)', car: 'Car', van: 'Van', bicycle: 'Bicycle' };
export const roleWords: Record<string, string> = { owner: 'Owner', counter: 'Counter', storekeeper: 'Storekeeper', dispatcher: 'Dispatcher', driver: 'Rider', accountant: 'Accountant' };

// Straight-line distance in km. Roads make it longer; it only puts the nearest drop first.
export const kmBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
export const kmWords = (km: number) => (km < 1 ? `${Math.max(50, Math.round(km * 20) * 50)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`);

export const errorOf = (message: string) => {
  const [n, ...rest] = message.split(':');
  const detail = rest.join(':').trim();
  // The database sends money in kobo; the words already carry the naira sign.
  return friendly(n.trim(), n.trim() === 'payment_required' ? formatNaira(detail.replace(/\D/g, '') || '0').slice(1).replace(/\.00$/, '') : detail);
};
