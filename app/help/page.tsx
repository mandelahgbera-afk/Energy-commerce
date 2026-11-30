import type { Metadata } from 'next';
import Link from 'next/link';
import { StaffNav } from '@/components/staff-nav';
import { screens } from '@/lib/screens';

// The guide: every screen, step by step, grouped by job, in the words the screens use. The "who sees
// what" table reads the same list as the nav, so it can't drift. Change the steps when a screen changes.
export const metadata: Metadata = { title: 'How to use' };

const jobs = [['owner', 'Owner'], ['counter', 'Counter'], ['dispatcher', 'Dispatcher'], ['storekeeper', 'Stock room'], ['driver', 'Rider'], ['accountant', 'Accountant']] as const;
const contents = [
  ['start', 'Getting started'], ['team', 'Adding the team'], ['counter', 'Selling at the counter'], ['orders', 'Orders and customers'],
  ['deliveries', 'How a delivery moves'], ['riders', 'The riders screen'], ['rider', 'For riders: My drops'], ['stock', 'The stock room'],
  ['requests', 'Quote requests'], ['readings', 'Readings'], ['labels', 'Shelf labels and the price list'], ['owner', 'Owner’s day'],
  ['books', 'Books'], ['settings', 'Settings'], ['customers', 'What customers see'],
] as const;

function Section({ id, title, who, children }: { id: string; title: string; who?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="card guide-section" style={{ padding: 'clamp(18px, 3vw, 24px)', display: 'flex', flexDirection: 'column', gap: 10, scrollMarginTop: 124 }}>
      <div>
        <h2 id={`${id}-h`} style={{ margin: 0, fontSize: 19, fontWeight: 600, letterSpacing: '-.015em' }}>{title}</h2>
        {who ? <p style={{ margin: '3px 0 0', fontSize: 13, fontWeight: 550, color: '#1B5CF0' }}>{who}</p> : null}
      </div>
      <div style={{ fontSize: 14.5, lineHeight: 1.6, color: '#434E5A', display: 'flex', flexDirection: 'column', gap: 10 }}>{children}</div>
    </section>
  );
}

function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="guide-steps">
      {items.map((it, i) => <li key={i}>{it}</li>)}
    </ol>
  );
}

function Row({ state, words }: { state: string; words: React.ReactNode }) {
  return (
    <div className="guide-row">
      <span className="tabular">{state}</span>
      <span>{words}</span>
    </div>
  );
}

const B = ({ children }: { children: React.ReactNode }) => <b style={{ fontWeight: 600, color: '#10161E' }}>{children}</b>;

export default function Help() {
  return (
    <main style={{ minHeight: '100vh', boxSizing: 'border-box', padding: '12px clamp(10px, 2vw, 28px) 56px' }}>
      <StaffNav label="Staff" wide={900} />
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <header style={{ padding: 'clamp(24px, 4vw, 40px) 4px 18px' }}>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 550, color: '#1B5CF0' }}>The guide</p>
          <h1 style={{ margin: '6px 0 0', fontSize: 'clamp(28px, 3.6vw, 40px)', lineHeight: 1.08, fontWeight: 600, letterSpacing: '-.03em' }}>How to use Power Store</h1>
          <p style={{ margin: '10px 0 0', fontSize: 16, lineHeight: 1.55, color: '#434E5A', maxWidth: 660 }}>
            Every screen, step by step, in the order the work happens. You only see the screens your job needs; the table below shows who sees what. Two rules hold everywhere: the database decides every naira and every stock move, and nothing is ever deleted, only reversed with a reason.
          </p>
        </header>

        <nav aria-label="On this page" className="card" style={{ padding: '16px 18px', marginBottom: 14 }}>
          <p style={{ margin: '0 0 10px', fontSize: 13.5, fontWeight: 600, color: '#2A3441' }}>On this page</p>
          <ol className="guide-contents">
            {contents.map(([id, t]) => <li key={id}><a href={`#${id}`}>{t}</a></li>)}
          </ol>
        </nav>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Section id="start" title="Getting started" who="Everyone">
            <Steps items={[
              <>Sign in at <B>Staff sign in</B> with your email and password. New? Open the link the owner sent you on WhatsApp and choose your password there.</>,
              <>The home page shows a tile for each screen your job can open, and the same screens sit along the top bar.</>,
              <><B>Tools</B>, at the top right of every screen, opens a calculator with VAT keys, quick notes kept on this phone or computer, a price check, and the solar sizing helper. It opens beside your work, so a sale stays open.</>,
              <>Where you see <B>Look again</B>, it fetches the latest from the shop.</>,
              <>If something can&apos;t be done, the screen says why in plain words and what to do next. Tapping twice never records twice: each tap carries its own key.</>,
              <>Forgot your password? Tap <B>Forgot password?</B> on the sign-in page, or ask the owner for a new sign-in link.</>,
            ]} />
            <div style={{ overflowX: 'auto' }}>
              <table className="guide-table">
                <caption>Who sees what</caption>
                <thead><tr><th scope="col">Screen</th>{jobs.map(([, n]) => <th key={n} scope="col">{n}</th>)}</tr></thead>
                <tbody>
                  {screens.filter((s) => s.href !== '/help').map((s) => (
                    <tr key={s.href}>
                      <th scope="row">{s.label}</th>
                      {jobs.map(([r, n]) => <td key={r}>{(s.roles as readonly string[]).includes(r) ? <span aria-label={`${n}: yes`}>●</span> : <span aria-label={`${n}: no`} style={{ color: '#C9D2DC' }}>–</span>}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section id="team" title="Adding the team" who="Owner">
            <Steps items={[
              <>Go to <Link href="/settings">Settings</Link> › The team › <B>Add a person</B>. For a rider you can also use <Link href="/riders">Riders</Link> › <B>Add a rider</B>.</>,
              <>Type their full name, their job, their phone and the email they will sign in with. For a rider, add what they ride and the plate number.</>,
              <>Tap <B>Add and get their link</B>, then <B>Send on WhatsApp</B>. WhatsApp opens with the message ready: send it.</>,
              <>They open the link on their phone, choose a password, and land on their screens. The link works once and runs out in 3 days. No email is sent.</>,
              <>Lost link or forgotten password: tap <B>New sign-in link</B> on their card. Older links stop working.</>,
              <>Someone leaves: untick <B>Can sign in</B> in Settings, or <B>Turn sign-in off</B> on the Riders screen. Their history stays.</>,
            ]} />
            <p style={{ margin: 0 }}>The discount limit in Settings is the most a person can take off a sale without asking you. If the email already signs in here, they keep their own password and no link is made.</p>
          </Section>

          <Section id="counter" title="Selling at the counter" who="Counter and owner · Counter screen">
            <p style={{ margin: 0 }}>A simple cash sale is five touches: <B>scan, scan, Cash, Exact, Complete</B>. If the network drops after Complete, the screen tries again with the same key, so it can never sell twice.</p>
            <div>
              <Row state="Scan box" words="Type a part number in any spelling (6205 2RS, 62052rs) or a size (25 52 15) and press Enter. Enter adds a part only when the number matches exactly; near matches are listed to tap. On a phone, the camera button reads barcodes." />
              <Row state="A battery or panel" words="Serials appear under the line, oldest first. The sale can't complete until every unit has its serial: the warranty starts today on that unit." />
              <Row state="Customer's phone" words="A known customer's name appears, trade prices apply, and Credit opens. What they owe shows under their name." />
              <Row state="Discount" words="Within your limit it spreads over every line. Above it, Complete stays off and says why: lower it or ask the owner." />
              <Row state="Cash" words="Exact, or rounded up to ₦1,000 / ₦5,000 / ₦10,000; the change to give is shown. Your till must be open." />
              <Row state="POS (card)" words="Goods leave now. The money counts once a second person matches it to the bank." />
              <Row state="Transfer" words="Goods stay until the money is confirmed against the bank. A screenshot alone doesn't count." />
              <Row state="Credit" words="Only for a known customer, inside their limit; over it, the owner decides." />
              <Row state="Waiting for the owner" words="The sale needs the owner's yes. Nothing leaves until then." />
            </div>
            <p style={{ margin: 0 }}><B>Closing the till:</B> count the drawer and type each note. The expected figure is never shown, before or after, so the count stays honest. Any difference goes to the owner; it never stops the close.</p>
          </Section>

          <Section id="orders" title="Orders and customers" who="Counter, dispatcher, accountant, owner · Orders screen">
            <p style={{ margin: 0 }}>Every order from the counter, the phone and the shop, with one stage worked out from the money and the goods:</p>
            <div>
              <Row state="Waiting for money" words="Not paid, or paid in part. Goods can't leave yet." />
              <Row state="Waiting for the owner" words="A discount or credit the owner has to approve." />
              <Row state="Paid, ready to go" words="Covered by money, a card tap waiting for its check, or credit. It can be packed and sent." />
              <Row state="On the way" words="A rider has the goods. They are held, not sold yet." />
              <Row state="Delivered" words="The customer's code was given at the door, or the goods were handed over at the shop." />
            </div>
            <Steps items={[
              <>Use the chips (<B>Open</B>, <B>Waiting for money</B>, <B>Ready to go</B>, <B>On the way</B>, <B>Delivered</B>) to narrow the list. <B>Show on the map</B> pins every drop and every rider out.</>,
              <><B>Send the link</B> opens WhatsApp to the customer with their tracking link. <B>Copy link</B> copies it for SMS.</>,
              <>The <B>Customers</B> tab finds anyone by name or phone. On their record: <B>Log what happened</B> (call, WhatsApp, visit, note) and <B>Follow up</B> with a day and a person. What is due today shows at the top of the list.</>,
            ]} />
          </Section>

          <Section id="deliveries" title="How a delivery moves" who="Counter, dispatcher, stock room, rider">
            <Steps items={[
              <><B>Book it</B> (Orders): on the order, tap <B>Book a delivery</B>. Address, landmark, who receives it, their phone, the day and time. Drop a pin if you know the spot; the customer can drop it from their link too. Send them the link.</>,
              <><B>Pick the rider</B> (Orders): on the order&apos;s card, choose from <B>Rider</B>. Each name shows if they are on duty, out with goods, or how many they already have to collect. The rider sees it at once under &ldquo;To collect at the shop&rdquo;.</>,
              <><B>Hand it over</B> (Stock room › Pack): once the money is in, the order is on the pack list with its rider already picked. Pick every line (scan each battery&apos;s serial), then <B>Give to</B> the rider. Nothing is sold yet; the goods are held for the customer.</>,
              <><B>Deliver it</B> (My drops): at the door the customer reads their 4-digit code from their tracking page. The rider types it, and that records the sale.</>,
              <><B>The customer rates it</B> on their tracking page, or reports a problem. It lands on the Riders screen.</>,
            ]} />
            <div>
              <Row state="Nobody at the door" words="The rider taps Couldn't, picks a reason and a new day. The goods come back to the shelf, still held, and the customer sees why. The same rider stays picked for the next try." />
              <Row state="Wrong code" words="Five wrong tries lock the drop. A dispatcher or the owner confirms it with a written reason the owner can read." />
              <Row state="Money at the door" words="Riders never collect money. Goods leave only when paid or on credit. A rider asking for money is a complaint." />
              <Row state="Where the rider is" words="Customers and the shop see the rider's last point only while they carry goods. Nothing is kept once the drop closes." />
            </div>
          </Section>

          <Section id="riders" title="The riders screen" who="Owner and dispatcher · Riders screen">
            <Steps items={[
              <>The map shows each rider carrying goods (a circle) and their drops (pins). It refreshes every half minute.</>,
              <>Each card shows the rider&apos;s state: <B>Off duty</B>, <B>On duty, free</B>, <B>Out with N drops</B>, <B>Hasn&apos;t joined yet</B> (their link is unused), or <B>Sign-in off</B>.</>,
              <>Figures: today&apos;s deliveries and returns, how many are waiting for them to collect, the last 30 days (delivered out of tries, and how many on the booked day), and the customers&apos; stars over 90 days.</>,
              <><B>What customers said</B> lists ratings and complaints. A complaint, or a 1 or 2 star rating, stays under <B>To look at</B> until someone writes what was done and taps <B>Close it</B>. Call the customer first, then the rider.</>,
              <>A complaint that comes by phone: on Orders, open the order and tap <B>Log a complaint</B>. It goes against the rider who had the goods.</>,
              <>Owner only: <B>Add a rider</B>, <B>New sign-in link</B>, <B>Edit</B> (phone, ride, plate) and <B>Turn sign-in off</B>.</>,
            ]} />
          </Section>

          <Section id="rider" title="For riders: My drops" who="Riders · My drops screen">
            <Steps items={[
              <>Tap <B>Start my day</B> when you begin. Allow location: your map uses it, and the shop sees you are working.</>,
              <><B>To collect at the shop</B> lists what is assigned to you. &ldquo;Ready&rdquo; means paid: ask the stock room for it. &ldquo;Not paid yet&rdquo; means wait.</>,
              <>Once the stock room gives it to you, it moves to <B>Your drops</B>. The map shows you and your drops, and the nearest drop is first with its distance.</>,
              <><B>Call</B> the customer before you go. <B>Directions</B> opens Google Maps.</>,
              <>At the door, hand over the goods only after the customer reads you their 4-digit code. Tap <B>Delivered</B>, type the code, <B>Confirm</B>.</>,
              <>Can&apos;t deliver? Tap <B>Couldn&apos;t</B>, pick what happened and the new day if they gave one, then bring the goods back to the stock room.</>,
              <>Tap <B>End my day</B> when you finish. You can&apos;t end it while you still carry goods.</>,
            ]} />
            <p style={{ margin: 0 }}><B>Never take money from a customer.</B> Everything is paid before the goods leave. Customers rate each delivery, and the owner sees it.</p>
          </Section>

          <Section id="stock" title="The stock room" who="Storekeeper, dispatcher, owner (counter and accountant too) · Stock room screen">
            <div>
              <Row state="Receive" words="A supplier's delivery: pick the supplier and the place, add each part and quantity, scan every serial. Stock goes up once you save." />
              <Row state="Pack" words="Paid orders waiting to leave. Open one, pick each line (the oldest battery is offered first), then Give to the rider for a delivery, or Hand over for a customer at the shop." />
              <Row state="Count" words="Count a shelf without seeing what the system expects. The owner approves any difference." />
            </div>
          </Section>

          <Section id="requests" title="Quote requests" who="Counter, accountant, owner · Requests screen">
            <p style={{ margin: 0 }}>Requests from the public shop. Call the customer, then make the quote: it is priced by the same rules as any quote, with trade prices for trade customers. Close a request once it is answered.</p>
          </Section>

          <Section id="readings" title="Readings" who="Counter, dispatcher, accountant, owner · Readings screen">
            <p style={{ margin: 0 }}>Find the customer by phone to see the equipment they bought. <B>Record a check</B> saves backup hours, charge, how it feels and a note. Their own page then shows how each unit is doing and when its battery is due.</p>
          </Section>

          <Section id="labels" title="Shelf labels and the price list" who="Owner (labels: storekeeper too)">
            <p style={{ margin: 0 }}><B>Shelf labels</B> prints A4 sheets of 24 labels with the name, today&apos;s price and a barcode. Scanning a label finds the part at the counter and in the stock room.</p>
            <p style={{ margin: 0 }}><B>Price list</B> brings in the shop&apos;s list from Excel: copy the rows and paste them, or choose a CSV. <B>Get the template</B> shows the columns. Every line is checked in plain words first, then saved all together or not at all.</p>
          </Section>

          <Section id="owner" title="Owner’s day" who="Owner and accountant · Owner’s day screen">
            <Steps items={[
              <>At the top, what needs you: discounts and credit to approve, credit requests, stock and safe counts that came out different, and holds that ran out. Yes or no, one tap each.</>,
              <><B>Money in today</B>, confirmed by the bank or counted into a till, then <B>Money in and money out</B> over 7, 30 or 90 days.</>,
              <><B>Who owes us</B>, <B>What is running out</B>, <B>Who is due for a new battery</B> (a sales lead) and <B>If the dollar moves</B>.</>,
            ]} />
          </Section>

          <Section id="books" title="Books" who="Accountant and owner · Books screen">
            <Steps items={[
              <>The month at a glance, then <B>Every entry</B>. Entries are never edited: a mistake gets <B>Reverse</B> with a reason.</>,
              <><B>Match the bank</B>: type the statement balance, add lines from the statement, and confirm each card tap or transfer under <B>Needs you</B> against them.</>,
              <><B>Close a month</B> once it is over: it lists every check, and each must be clear. Only the owner closes it. Nothing can be added to a closed month or changed in it; corrections go into the next month as reversals.</>,
            ]} />
          </Section>

          <Section id="settings" title="Settings" who="Owner · Settings screen">
            <p style={{ margin: 0 }}><B>The shop</B>: name, phone, address and hours shown to customers. <B>Selling rules</B>: how long unpaid goods are held, how long a deposit holds them, the most a till can pay out, and when a battery is due. <B>The team</B>: jobs, discount limits, sign-in on or off, new people and new sign-in links. Every change is recorded with who made it.</p>
          </Section>

          <Section id="customers" title="What customers see" who="Customers, no account needed">
            <div>
              <Row state="Tracking page" words="From the link you send or their receipt: the stage, the delivery day, the rider's first name and last point while out, the 4-digit code for the door, and a button to drop their pin." />
              <Row state="After delivery" words="One to five stars and a quick reason, or Report a problem: late, rude, asked for money, damaged or missing goods, didn't call, never came." />
              <Row state="Their equipment" words="The receipt link also shows what they own, its warranty, and how each unit is doing." />
              <Row state="The public shop" words="Today's prices and stock bands, the solar sizer, and a quote request form." />
            </div>
          </Section>
        </div>
      </div>
      <style>{`
        .guide-contents { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 4px 16px; margin: 0; padding: 0; list-style: none; font-size: 14px; }
        .guide-contents a, .guide-section a { color: #1B5CF0; font-weight: 550; }
        .guide-steps { margin: 0; padding-left: 22px; display: grid; gap: 7px; list-style: decimal; }
        .guide-steps li::marker { color: #1B5CF0; font-weight: 650; }
        .guide-row { display: flex; flex-wrap: wrap; gap: 4px 14px; padding: 9px 0; border-bottom: 1px solid #F1F3F5; font-size: 14px; }
        .guide-row > span:first-child { flex: 0 0 180px; font-weight: 600; color: #10161E; }
        .guide-row > span:last-child { flex: 1 1 260px; }
        .guide-table { width: 100%; min-width: 560px; border-collapse: collapse; font-size: 13.5px; }
        .guide-table caption { text-align: left; font-weight: 600; color: #10161E; padding: 6px 0 8px; font-size: 14.5px; }
        .guide-table th, .guide-table td { padding: 7px 8px; border-bottom: 1px solid #F1F3F5; text-align: center; }
        .guide-table th[scope='row'], .guide-table thead th:first-child { text-align: left; color: #10161E; }
        .guide-table thead th { font-weight: 600; color: #434E5A; font-size: 12.5px; }
        .guide-table td span { color: #1B5CF0; }
      `}</style>
    </main>
  );
}
