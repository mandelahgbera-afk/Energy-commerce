'use client';

// A new team member's first visit, from the one-time link the owner sent them. They see who they
// are joining as, choose a password, and are signed straight in. The link works once and runs out
// in 3 days; the owner can make a new one from Riders or Settings.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { browserDb, connected } from '@/lib/supabase';
import { errorOf } from '@/lib/orders';
import { Spinner } from '@/components/kit/feel';
import { Mark } from '@/components/staff-nav';

const field = 'h-12 w-full rounded-field border border-ink/15 bg-white px-4 text-[15.5px] text-ink outline-none transition-[border-color,box-shadow] focus:border-action focus:shadow-[0_0_0_4px_rgba(27,92,240,.12)]';
const joiningAs: Record<string, string> = { driver: 'a rider', counter: 'counter staff', storekeeper: 'the storekeeper', dispatcher: 'a dispatcher', accountant: 'the accountant', owner: 'an owner' };
type Preview = { name: string; role: string; email: string; shop: string | null };

export default function Join() {
  const router = useRouter();
  const [code, setCode] = useState<string | null>(null);
  const [who, setWho] = useState<Preview | null | 'gone'>(null);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get('c');
    setCode(c);
    if (!c || !/^[0-9a-f-]{36}$/i.test(c) || !connected()) { setWho('gone'); return; }
    void browserDb().rpc('join_preview', { p_code: c }).then(({ data, error }) => setWho(error ? 'gone' : (data as Preview)));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !code || password.length < 8) return;
    setBusy(true);
    setMessage(null);
    const db = browserDb();
    const { data: email, error } = await db.rpc('claim_join', { p_code: code, p_password: password });
    if (error) { setMessage(errorOf(error.message)); setBusy(false); return; }
    await db.auth.signOut();
    const signed = await db.auth.signInWithPassword({ email: String(email), password });
    if (signed.error) { setMessage('Your password is set. Sign in with your email and the new password.'); setBusy(false); return; }
    router.push(who && who !== 'gone' && who.role === 'driver' ? '/rider' : '/');
  };

  return (
    <main className="grid min-h-screen place-items-center px-5 py-10">
      <div className="w-full max-w-[400px]">
        <div className="glass rise rounded-[26px] px-6 pb-6 pt-8 sm:px-7">
          <Mark size={44} />
          {who === null ? <p role="status" className="mt-5 text-[15px] text-ink/60">Opening your link…</p> : who === 'gone' ? (
            <>
              <h1 className="mt-5 text-[26px] font-semibold tracking-[-.03em]">This link has run out</h1>
              <p className="mt-2 text-[15px] leading-relaxed text-ink/70">It was used already, or it is older than 3 days. Ask the owner to send you a new one. If you already chose a password, sign in.</p>
              <Link href="/login" className="press mt-6 flex h-[52px] items-center justify-center rounded-[15px] bg-action text-[15.5px] font-semibold text-white">Sign in</Link>
            </>
          ) : (
            <>
              <h1 className="mt-5 text-[26px] font-semibold tracking-[-.03em]">Welcome, {who.name.split(' ')[0]}</h1>
              <p className="mt-1 text-[14.5px] leading-relaxed text-ink/60">You are joining {who.shop || 'the shop'} as {joiningAs[who.role] ?? 'part of the team'}. Choose a password: you sign in with it from now on.</p>
              <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
                <label className="flex flex-col gap-1.5 text-[13px] font-medium text-ink/70">
                  Your email, to sign in with
                  <input type="email" readOnly value={who.email} autoComplete="username" className={`${field} bg-soft text-ink/70`} />
                </label>
                <label className="flex flex-col gap-1.5 text-[13px] font-medium text-ink/70">
                  New password, at least 8 characters
                  <span className="relative">
                    <input type={show ? 'text' : 'password'} required minLength={8} autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value.slice(0, 72))} className={`${field} pr-20`} />
                    <button type="button" onClick={() => setShow(!show)} aria-pressed={show} className="absolute right-1.5 top-1.5 h-9 rounded-[10px] px-3 text-[13px] font-medium text-ink/60 hover:bg-soft">{show ? 'Hide' : 'Show'}</button>
                  </span>
                </label>
                {message ? <p className="rise rounded-small bg-warn/10 p-3 text-sm text-warn" role="alert">{message}</p> : null}
                <button type="submit" disabled={busy || password.length < 8} className="press mt-1 flex h-[52px] items-center justify-center gap-2 rounded-[15px] bg-action text-[15.5px] font-semibold text-white shadow-[0_10px_24px_rgba(27,92,240,.26)] disabled:opacity-60">
                  {busy ? <><Spinner size={18} />Setting it up…</> : 'Set my password and start'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
