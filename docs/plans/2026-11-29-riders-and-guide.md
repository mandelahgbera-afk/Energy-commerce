# Riders, dispatch and the guide (2026-11-29)

The owner, on the delivery system of 25 Nov: "kinda makes no sense ... where are the riders
added? ... where is the rider's own live radar? any complaint on that rider?" and "a how to use
manual should be part of the navigation blocks in the admin homepage".

## What was wrong

- A rider could only be made by the developer: Settings said "Adding a new person's login is
  done with the developer for now".
- Choosing a rider happened only in the stock room, at hand-over, from a list of bare names. The
  orders board had no rider control, so the counter and dispatcher couldn't plan who goes where.
- The rider's map was hidden behind a button, showed no "you", and gave no distances or order.
- Nobody could say how a rider was doing: no rating, no complaint, no figures, no profile.
- The only manual was a page about the counter, behind a small "Help" link.

## The flow after this change

1. **Add the rider** (Owner, on Riders or Settings): name, phone, email, vehicle and plate. The
   app makes a one-time sign-in link, valid 3 days, and opens WhatsApp to the rider's number
   with it. The rider opens it, chooses a password, and lands on My drops. No email is sent.
2. **Book the delivery** (Counter, on Orders): address, day, time, landmark, as before.
3. **Assign a rider** (Counter or dispatcher, on Orders): any time after booking, from a list
   that shows each rider's load and whether they're on duty. The rider sees it at once under
   "To collect at the shop", marked ready or not paid yet.
4. **Hand over** (Stock room): the assigned rider is already picked; the storekeeper packs,
   scans serials, and taps Give to. The goods are held, not sold, as before.
5. **Deliver** (Rider): the rider starts the day ("On duty"), sees their own map with a live
   "You" dot and the drops numbered nearest first, with distance. The customer's 4-digit code
   sells the goods at the door, as before.
6. **The customer rates** the delivery on the tracking link, one to five stars and a quick
   reason, or reports a problem (late, rude, asked for money, damaged or missing, didn't call).
   Staff can log a complaint that came in by phone. A complaint or a 1–2 star rating stays open
   on the Riders screen until the owner or dispatcher writes what was done.
7. **Riders screen** (Owner and dispatcher): every rider with their status (off duty, free, out
   with N, hasn't joined), live position while they carry goods, today's and 30 days' figures
   (delivered, failed, on-time share, rating), open complaints, and Call, WhatsApp, a new
   sign-in link, and turn off sign-in.

## Decisions

- **Sign-in links, not email invites or open sign-up.** Supabase's own mail server only sends
  to the project's team since Sept 2024, and go-live keeps "Allow new users to sign up" off.
  So the database makes the login itself, in the shape the project's scripts already use
  (`db-pass`, `db-demo-deliveries`), and the rider sets the password through a single-use code.
  The password is hashed by Postgres's bcrypt, which Supabase Auth reads. No service key goes
  into the web app, and nothing in Supabase needs changing. A person who forgets their password
  gets a new link from the owner.
- **An email that already has a login isn't taken over.** The person is added as staff and signs
  in with the password they have; no link is made for that login.
- **Assigning is separate from handing over** (`assigned_rider`), so it survives a failed try and
  the stock room sees who is coming. Handing over to someone else is still allowed and
  updates the assignment.
- **Positions stay as private as before.** The server keeps a rider's last point only while they
  carry goods, and wipes it when the drop closes. The rider's own "You" dot comes from their
  phone and isn't stored. On duty is a single time stamp, not a trail.
- **A rider can't go off duty with goods on the bike.**
- **Riders never collect money.** Goods leave only when paid or on credit, so the tracking page
  says so and "asked for extra money" is a complaint, the most common one Lagos buyers report.
- **One rating per order; up to three problem reports per order.** Ratings open only after the
  delivery; reports from the moment a rider is out until 7 days after delivery.
- **Failed tries count against a rider only when the rider recorded them.** A dispatcher's fail
  can't tell which rider was out. (shortcut: upgrade if dispatchers start failing drops often.)

## Research

- Onfleet, the reference dispatch app, adds a driver by name and phone and sends a link to
  sign in; dispatchers assign tasks, which appear in the driver's list at once; the live map
  shows drivers on duty, and drivers toggle on and off duty.
  https://support.onfleet.com/hc/en-us/articles/360023910151-Add-a-Driver ·
  https://onfleet.com/driver-app · https://onfleet.com/features
- Delivery feedback works best on the tracking page right after the drop, as stars plus a quick
  reason, rolled up per driver, with someone closing the loop on bad ones.
  https://elogii.com/features/driver-ratings-and-feedback/ ·
  https://detrack.com/tutorials/how-to-let-your-customers-leave-feedback-automatically/ ·
  https://help.usenash.com/articles/7020818491-collect-delivery-feedback ·
  https://routinguk.descartes.com/resources/benefits-of-transactional-feedback-for-last-mile-delivery ·
  https://locus.sh/blogs/delivery-feedback-software-logistics/
- Lagos buyers' complaints about dispatch riders: lateness in traffic, rudeness, extra or
  redelivery charges asked at the door, missing or damaged goods.
  https://nairametrics.com/2020/07/16/how-delivery-firms-fleece-their-patrons/ ·
  https://techcabal.com/2023/05/25/how-lagos-traffic-is-hindering-food-delivery-businesses/ ·
  https://technext.ng/2022/07/04/the-real-stories-of-lagos-dispatch-riders/ ·
  https://dailytrust.com/inside-life-of-dispatch-riders/
- Supabase's default mail server sends only to team members since 26 Sept 2024.
  https://supabase.com/changelog/29370-supabase-auth-changes-to-default-email-provider ·
  https://supabase.com/docs/guides/auth/auth-smtp

## Where it lives

- Database: `supabase/migrations/20261129000000_riders.sql`.
- Screens: `/riders` (new), `/join` (new), `/rider`, `/orders`, `/stock`, `/track`, `/settings`.
- The guide: `/help`, a tile on the home page for every role.
