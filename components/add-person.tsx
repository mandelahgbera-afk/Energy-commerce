'use client';

// Adding a person to the team, from Riders or Settings. The database makes their login and a
// one-time link; the owner sends the link on WhatsApp and the person chooses their own password.
// No email is sent, so nothing waits on the mail server. Why: docs/plans/2026-11-29-riders-and-guide.md.
import { useEffect, useRef, useState } from 'react';
import type { browserDb } from '@/lib/supabase';
import { errorOf, joinMessage, joinUrl, localPhone, roleWords, vehicleWords, waLink } from '@/lib/orders';
import { Spinner, Tick } from '@/components/kit/feel';

type Db = ReturnType<typeof browserDb>;
export type NewLink = { code: string; expires_at: string };

const ghost = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 46, padding: '0 16px', border: '1px solid rgba(16,24,34,.14)', borderRadius: 12, background: '#FFFFFF', color: '#10161E', font: '500 14.5px var(--sans)', cursor: 'pointer', textDecoration: 'none' } as const;
const solid = (on: boolean) => ({ ...ghost, border: 0, background: on ? '#1B5CF0' : '#C9D2DC', color: '#FFFFFF', font: '600 15px var(--sans)', cursor: on ? 'pointer' : 'default' }) as const;
const input = { width: '100%', minHeight: 48, boxSizing: 'border-box', padding: '10px 14px', border: '1px solid rgba(16,24,34,.16)', borderRadius: 12, background: '#FFFFFF', color: '#10161E', font: '400 15.5px var(--sans)' } as const;
const label = { display: 'grid', gap: 6, fontSize: 13.5, fontWeight: 600, color: '#2A3441' } as const;
const roles = ['driver', 'counter', 'storekeeper', 'dispatcher', 'accountant'] as const;

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="sheet-title" className="sheet rise">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h2 id="sheet-title" style={{ margin: 0, fontSize: 21, fontWeight: 600, letterSpacing: '-.02em' }}>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="press" style={{ ...ghost, width: 44, padding: 0, fontSize: 20 }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

// The link, ready to send: WhatsApp to their number, or copy it for another way.
export function LinkReady({ name, phone, link, shopName, onDone }: { name: string; phone: string | null; link: NewLink; shopName: string | null; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const until = new Date(link.expires_at).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'short' });
  return (
    <div className="rise" style={{ marginTop: 16 }}>
      <p style={{ display: 'flex', alignItems: 'center', gap: 10, margin: 0, fontSize: 15.5, fontWeight: 550 }}>
        <span style={{ display: 'grid', placeItems: 'center', width: 28, height: 28, flex: 'none', borderRadius: 14, background: '#0D9465' }}><Tick size={16} /></span>
        Send {name.trim().split(' ')[0]} their sign-in link
      </p>
      <p style={{ margin: '10px 0 0', fontSize: 14.5, lineHeight: 1.5, color: '#434E5A' }}>
        They open it on their phone, choose a password, and they are in. It works once and runs out on {until}. If they lose it, make a new one from their card.
      </p>
      <p style={{ margin: '10px 0 0', padding: '10px 12px', borderRadius: 10, background: '#F6F8FA', fontFamily: 'var(--mono)', fontSize: 12.5, wordBreak: 'break-all', color: '#2A3441' }}>{joinUrl(link.code)}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
        {phone ? <a href={waLink(phone, joinMessage(name, shopName, link.code))} target="_blank" rel="noopener noreferrer" className="press" style={solid(true)}>Send on WhatsApp to {localPhone(phone)}</a> : null}
        <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(joinUrl(link.code)); setCopied(true); } catch {} }} className="press" style={ghost}>{copied ? 'Copied' : 'Copy the link'}</button>
        <button type="button" onClick={onDone} className="press" style={ghost}>Done</button>
      </div>
    </div>
  );
}

export function AddPerson({ db, role: fixed, shopName, onClose, onAdded }: { db: Db; role?: (typeof roles)[number]; shopName: string | null; onClose: () => void; onAdded: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<string>(fixed ?? 'driver');
  const [vehicle, setVehicle] = useState('motorbike');
  const [plate, setPlate] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<{ link: NewLink | null; phone: string | null } | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const rider = role === 'driver';
  const ok = name.trim().length >= 2 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) && (!rider || phone.replace(/\D/g, '').length >= 10);

  const save = async () => {
    if (busy || !ok) return;
    setBusy(true);
    setProblem(null);
    const { data, error } = await db.rpc('add_staff', { p_name: name.trim(), p_role: role, p_email: email.trim(), p_phone: phone.trim() || null,
      p_vehicle: rider ? vehicle : null, p_plate: rider ? plate.trim() || null : null });
    setBusy(false);
    if (error) { setProblem(errorOf(error.message)); return; }
    const digits = phone.replace(/\D/g, '');
    setDone({ link: (data as { link: NewLink | null }).link, phone: digits ? (digits.startsWith('0') ? `234${digits.slice(1)}` : digits) : null });
    onAdded();
  };

  return (
    <Sheet title={done ? `${name.trim().split(' ')[0]} is on the team` : fixed === 'driver' ? 'Add a rider' : 'Add a person'} onClose={onClose}>
      {done ? (done.link ? <LinkReady name={name} phone={done.phone} link={done.link} shopName={shopName} onDone={onClose} /> : (
        <div className="rise" style={{ marginTop: 16 }}>
          <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.5, color: '#434E5A' }}>That email already has a sign-in here, so they keep their own password. Tell them to sign in as usual: they will see the {roleWords[role]} screens.</p>
          <button type="button" onClick={onClose} className="press" style={{ ...ghost, marginTop: 14 }}>Done</button>
        </div>
      )) : (
        <form onSubmit={(e) => { e.preventDefault(); void save(); }} style={{ display: 'grid', gap: 14, marginTop: 16 }}>
          <label style={label}>Full name<input ref={first} value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} autoComplete="off" placeholder="Emeka Okafor" style={input} /></label>
          {fixed ? null : (
            <label style={label}>Job<select value={role} onChange={(e) => setRole(e.target.value)} style={input}>
              {roles.map((r) => <option key={r} value={r}>{roleWords[r]}</option>)}
            </select></label>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <label style={label}>Phone{rider ? '' : ' (optional)'}<input value={phone} onChange={(e) => setPhone(e.target.value.slice(0, 20))} inputMode="tel" autoComplete="off" placeholder="0803 123 4567" style={{ ...input, fontFamily: 'var(--mono)' }} /></label>
            <label style={label}>Email, to sign in with<input value={email} onChange={(e) => setEmail(e.target.value.slice(0, 254))} type="email" inputMode="email" autoComplete="off" placeholder="emeka@gmail.com" style={input} /></label>
          </div>
          {rider ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
              <label style={label}>Rides<select value={vehicle} onChange={(e) => setVehicle(e.target.value)} style={input}>
                {Object.entries(vehicleWords).map(([v, w]) => <option key={v} value={v}>{w}</option>)}
              </select></label>
              <label style={label}>Plate number (optional)<input value={plate} onChange={(e) => setPlate(e.target.value.slice(0, 15))} autoComplete="off" placeholder="LND 123 XY" style={{ ...input, fontFamily: 'var(--mono)', textTransform: 'uppercase' }} /></label>
            </div>
          ) : null}
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: '#55606C' }}>No email is sent. You get a one-time link to send on WhatsApp, and they choose their own password with it.</p>
          {problem ? <p role="alert" style={{ margin: 0, padding: '10px 14px', borderRadius: 12, background: '#FDF3E7', color: '#92400E', fontSize: 14.5 }}>{problem}</p> : null}
          <button type="submit" disabled={busy || !ok} className="press" style={{ ...solid(!busy && ok), minHeight: 52 }}>{busy ? <><Spinner size={18} />Adding…</> : 'Add and get their link'}</button>
        </form>
      )}
    </Sheet>
  );
}
