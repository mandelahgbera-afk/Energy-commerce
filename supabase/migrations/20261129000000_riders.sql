-- Power Store (2026-11-29): staff added in the app, riders assigned ahead of hand-over, the
-- riders board, and the customer's rating and complaints. Design and evidence:
-- docs/plans/2026-11-29-riders-and-guide.md. The 25 Nov delivery rules stand unchanged:
-- goods out are held, not sold, and only the customer's code sells them at the door.

-- A person's phone and ride, and when they started today. On duty is one time stamp, never a trail.
alter table staff
  add column phone text check (phone ~ '^234[0-9]{10}$'),
  add column vehicle text check (vehicle in ('motorbike', 'tricycle', 'car', 'van', 'bicycle')),
  add column plate text check (length(plate) between 2 and 15),
  add column on_duty_since timestamptz;

-- One-time links that let a new person choose their own password. No email is sent: the owner
-- passes the link on WhatsApp. Only the functions below read this table.
create table staff_links (
  code uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff(id),
  made_by uuid not null references staff(id),
  made_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index staff_links_staff on staff_links (staff_id);

-- Who is meant to take a booked drop. Kept apart from rider_id, which a failed try clears.
alter table shipments add column assigned_rider uuid references staff(id);
create index shipments_assigned on shipments (assigned_rider) where status = 'booked';

-- What customers and staff said about a drop. A complaint, or a rating of 1 or 2, stays open
-- until the owner or a dispatcher writes what was done.
create table delivery_feedback (
  id bigint generated always as identity primary key,
  order_id uuid not null references orders(id),
  rider_id uuid references staff(id),
  source text not null check (source in ('customer', 'staff')),
  rating int check (rating between 1 and 5),
  tags text[] not null default '{}' check (tags <@ array['on_time', 'polite', 'careful', 'called_ahead', 'late', 'rude', 'asked_money', 'damaged', 'no_call']),
  kind text check (kind in ('late', 'rude', 'asked_money', 'damaged', 'no_call', 'never_came', 'other')),
  note text check (length(note) <= 500),
  logged_by uuid references staff(id),
  client_key text unique,
  needs_action boolean not null,
  at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references staff(id),
  resolution text check (length(resolution) <= 300),
  check ((rating is null) <> (kind is null)),
  check (resolved_at is null or (needs_action and resolved_by is not null and resolution is not null))
);
create unique index delivery_feedback_one_rating on delivery_feedback (order_id) where rating is not null;
create index delivery_feedback_rider on delivery_feedback (rider_id, at desc);
create index delivery_feedback_open on delivery_feedback (at) where needs_action and resolved_at is null;

do $$
declare t text;
begin
  foreach t in array array['staff_links', 'delivery_feedback'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated, service_role', t);
  end loop;
end $$;

-- Handing goods to a rider makes them the assigned one, so a failed try comes back to them.
create function i_keep_assigned() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.assigned_rider := new.rider_id;
  return new;
end $$;
create trigger shipments_keep_assigned before update of status on shipments
  for each row when (new.status = 'out') execute function i_keep_assigned();

-- The rider a complaint is about: whoever had the goods, else whoever recorded the failed try,
-- else whoever is assigned. A dispatcher's failed try can't say which rider was out.
create function i_drop_rider(s shipments) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    case when s.status in ('out', 'delivered') then s.rider_id end,
    (select e.actor from order_events e join staff st on st.id = e.actor and st.role = 'driver'
      where e.order_id = s.order_id and e.kind = 'failed' order by e.at desc limit 1),
    s.assigned_rider);
$$;

-- A login with no password yet, in the shape Supabase Auth makes. Only add_staff calls it.
create function i_new_login(p_email text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token)
    values (coalesce((select instance_id from auth.users limit 1), '00000000-0000-0000-0000-000000000000'), v_id,
      'authenticated', 'authenticated', p_email, '', '{"provider":"email","providers":["email"]}', '{}',
      now(), now(), '', '', '', '', '', '', '', '');
  insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (v_id::text, v_id, jsonb_build_object('sub', v_id, 'email', p_email, 'email_verified', true, 'phone_verified', false), 'email', now(), now());
  return v_id;
end $$;

create function i_new_link(p_staff uuid, p_me uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l staff_links;
begin
  update staff_links set expires_at = now() where staff_id = p_staff and used_at is null and expires_at > now();
  insert into staff_links (staff_id, made_by, expires_at) values (p_staff, p_me, now() + interval '3 days') returning * into l;
  return jsonb_build_object('code', l.code, 'expires_at', l.expires_at);
end $$;

-- The owner adds a person. A new email gets a login and a one-time link to choose a password;
-- an email that already signs in keeps its own password and gets no link, so no login is taken over.
create function add_staff(p_name text, p_role staff_role, p_email text, p_phone text default null, p_vehicle text default null,
  p_plate text default null, p_discount_limit numeric default 0) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array[]::staff_role[]);
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text;
  v_user uuid;
  v_new boolean := false;
  v_link jsonb;
begin
  if p_role is null then raise exception 'bad_choice'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 or length(p_name) > 60 then raise exception 'name_required'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then raise exception 'bad_email'; end if;
  if nullif(trim(p_phone), '') is not null then v_phone := normalize_phone(p_phone);
  elsif p_role = 'driver' then raise exception 'phone_required'; end if;
  if p_vehicle is not null and p_vehicle not in ('motorbike', 'tricycle', 'car', 'van', 'bicycle') then raise exception 'bad_choice'; end if;
  if length(coalesce(trim(p_plate), '')) > 15 then raise exception 'note_too_long'; end if;
  if p_discount_limit is null or p_discount_limit not between 0 and 100 then raise exception 'bad_discount'; end if;
  select id into v_user from auth.users where lower(email) = v_email;
  if v_user is not null and exists (select 1 from staff where id = v_user) then raise exception 'already_staff'; end if;
  if v_user is null then v_user := i_new_login(v_email); v_new := true; end if;
  insert into staff (id, name, role, discount_limit_pct, phone, vehicle, plate)
    values (v_user, trim(p_name), p_role, p_discount_limit, v_phone, p_vehicle, nullif(upper(trim(p_plate)), ''));
  if v_new then v_link := i_new_link(v_user, me); end if;
  perform i_audit(me, 'add_staff', 'staff', v_user::text, jsonb_build_object('role', p_role, 'link', v_link is not null));
  return jsonb_build_object('staff_id', v_user, 'link', v_link);
end $$;

-- A rider's phone, ride and plate, changed by the owner.
create function save_staff_details(p_staff uuid, p_phone text, p_vehicle text default null, p_plate text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array[]::staff_role[]);
begin
  if p_vehicle is not null and p_vehicle not in ('motorbike', 'tricycle', 'car', 'van', 'bicycle') then raise exception 'bad_choice'; end if;
  if length(coalesce(trim(p_plate), '')) > 15 then raise exception 'note_too_long'; end if;
  update staff set phone = case when nullif(trim(p_phone), '') is null then null else normalize_phone(p_phone) end,
    vehicle = p_vehicle, plate = nullif(upper(trim(p_plate)), '') where id = p_staff;
  if not found then raise exception 'no_such_staff'; end if;
  perform i_audit(me, 'save_staff_details', 'staff', p_staff::text, jsonb_build_object('vehicle', p_vehicle));
end $$;

-- A fresh link for someone who lost theirs or forgot their password. Older links stop working.
create function new_sign_in_link(p_staff uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array[]::staff_role[]);
  v_link jsonb;
begin
  if not exists (select 1 from staff where id = p_staff and active) then raise exception 'no_such_staff'; end if;
  v_link := i_new_link(p_staff, me);
  perform i_audit(me, 'new_sign_in_link', 'staff', p_staff::text, '{}');
  return v_link;
end $$;

-- What the join page shows before the person chooses a password.
create function join_preview(p_code uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  l staff_links;
  st staff;
begin
  select * into l from staff_links where code = p_code;
  select * into st from staff where id = l.staff_id;
  if l.code is null or l.used_at is not null or l.expires_at <= now() or not st.active then raise exception 'link_expired'; end if;
  return jsonb_build_object('name', st.name, 'role', st.role, 'email', (select email from auth.users where id = st.id),
    'shop', (select shop_name from shop_settings where id));
end $$;

-- The person chooses a password through their link, once. Postgres's bcrypt is the hash Supabase Auth reads.
create function claim_join(p_code uuid, p_password text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l staff_links;
  v_email text;
begin
  select * into l from staff_links where code = p_code for update;
  if not found or l.used_at is not null or l.expires_at <= now()
     or not exists (select 1 from staff where id = l.staff_id and active) then raise exception 'link_expired'; end if;
  if length(coalesce(p_password, '')) < 8 or octet_length(p_password) > 72 then raise exception 'bad_password'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
    email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
    where id = l.staff_id returning email into v_email;
  update staff_links set used_at = now() where code = p_code;
  perform i_audit(l.staff_id, 'claim_join', 'staff', l.staff_id::text, '{}');
  return v_email;
end $$;

-- Who should take a booked drop. Null takes the rider off. Allowed until the goods leave.
create function assign_rider(p_order uuid, p_rider uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array['counter', 'dispatcher', 'storekeeper']::staff_role[]);
  s shipments;
begin
  select * into s from shipments where order_id = p_order for update;
  if not found then raise exception 'no_delivery_booked'; end if;
  if s.status = 'out' then raise exception 'order_on_delivery'; end if;
  if s.status = 'delivered' or not exists (select 1 from orders where id = p_order and goods_status in ('waiting', 'part_delivered')) then
    raise exception 'order_not_open';
  end if;
  if p_rider is not null and not exists (select 1 from staff where id = p_rider and active and role = 'driver') then raise exception 'not_a_rider'; end if;
  update shipments set assigned_rider = p_rider where id = s.id;
  perform i_audit(me, 'assign_rider', 'order', p_order::text, jsonb_build_object('rider', p_rider));
end $$;

-- The rider starts or ends the day. Nobody goes off duty with goods on the bike.
create function set_on_duty(p_on boolean) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array['driver']::staff_role[]);
  v_since timestamptz;
begin
  if not coalesce(p_on, false) and exists (select 1 from shipments where rider_id = me and status = 'out') then raise exception 'goods_still_out'; end if;
  update staff set on_duty_since = case when p_on then coalesce(on_duty_since, now()) end where id = me returning on_duty_since into v_since;
  return v_since;
end $$;

-- The rider's day: drops out with them, drops to collect at the shop, today's count and their rating.
create function rider_day() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array['driver']::staff_role[]);
begin
  return jsonb_build_object(
    'me', (select jsonb_build_object('name', name, 'on_duty_since', on_duty_since, 'vehicle', vehicle, 'plate', plate) from staff where id = me),
    'drops', my_drops(),
    'collect', (select coalesce(jsonb_agg(jsonb_build_object(
        'order_id', o.id, 'invoice_no', o.invoice_no, 'customer', c.name, 'address', s.address, 'landmark', s.landmark,
        'scheduled_on', s.scheduled_on, 'time_of_day', s.time_of_day, 'ready', not o.needs_approval and i_order_covered(o),
        'items', (select string_agg(p.name || ' × ' || rtrim(to_char(l.qty - l.delivered_qty, 'FM999990.###'), '.'), ', ' order by p.name)
          from order_lines l join products p on p.id = l.product_id where l.order_id = o.id and l.delivered_qty < l.qty))
      order by s.scheduled_on, array_position(array['morning', 'afternoon', 'evening'], s.time_of_day) nulls last), '[]')
      from shipments s join orders o on o.id = s.order_id left join customers c on c.id = o.customer_id
      where s.status = 'booked' and s.assigned_rider = me and o.goods_status in ('waiting', 'part_delivered')),
    'today', jsonb_build_object(
      'delivered', (select count(*) from order_events e join shipments s on s.order_id = e.order_id
        where e.kind = 'delivered' and s.rider_id = me and (e.at at time zone 'Africa/Lagos')::date = shop_today()),
      'failed', (select count(*) from order_events e where e.kind = 'failed' and e.actor = me and (e.at at time zone 'Africa/Lagos')::date = shop_today())),
    'rating', (select jsonb_build_object('average', round(avg(rating), 1), 'count', count(*)) from delivery_feedback
      where rider_id = me and rating is not null and at > now() - interval '90 days'));
end $$;

-- The riders board: every rider with where they stand, their figures and what customers said.
-- A position shows only while the rider carries goods, as on the customer's page.
create function riders_board() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array['dispatcher']::staff_role[]);
begin
  return jsonb_build_object(
    'riders', (select coalesce(jsonb_agg(r.j order by r.active desc, r.name), '[]') from (
      select st.active, st.name, jsonb_build_object(
        'id', st.id, 'name', st.name, 'phone', st.phone, 'vehicle', st.vehicle, 'plate', st.plate, 'active', st.active,
        'joined', st.created_at, 'on_duty_since', st.on_duty_since,
        'link_waiting', exists (select 1 from staff_links k where k.staff_id = st.id and k.used_at is null and k.expires_at > now())
          and not exists (select 1 from staff_links k where k.staff_id = st.id and k.used_at is not null),
        'out', (select count(*) from shipments s where s.rider_id = st.id and s.status = 'out'),
        'collect', (select count(*) from shipments s join orders o on o.id = s.order_id
          where s.assigned_rider = st.id and s.status = 'booked' and o.goods_status in ('waiting', 'part_delivered')),
        'position', (select jsonb_build_object('lat', s.rider_lat, 'lng', s.rider_lng, 'seen_at', s.rider_seen_at) from shipments s
          where s.rider_id = st.id and s.status = 'out' and s.rider_seen_at is not null order by s.rider_seen_at desc limit 1),
        'today', (select jsonb_build_object(
            'delivered', count(*) filter (where e.kind = 'delivered'),
            'failed', count(*) filter (where e.kind = 'failed'))
          from order_events e left join shipments s on s.order_id = e.order_id
          where (e.at at time zone 'Africa/Lagos')::date = shop_today()
            and ((e.kind = 'delivered' and s.rider_id = st.id) or (e.kind = 'failed' and e.actor = st.id))),
        'month', (select jsonb_build_object(
            'delivered', count(*) filter (where e.kind = 'delivered'),
            'on_time', count(*) filter (where e.kind = 'delivered' and (e.at at time zone 'Africa/Lagos')::date <= s.scheduled_on),
            'failed', count(*) filter (where e.kind = 'failed'))
          from order_events e left join shipments s on s.order_id = e.order_id
          where e.at > now() - interval '30 days'
            and ((e.kind = 'delivered' and s.rider_id = st.id) or (e.kind = 'failed' and e.actor = st.id))),
        'rating', (select jsonb_build_object('average', round(avg(f.rating), 1), 'count', count(*)) from delivery_feedback f
          where f.rider_id = st.id and f.rating is not null and f.at > now() - interval '90 days'),
        'open', (select count(*) from delivery_feedback f where f.rider_id = st.id and f.needs_action and f.resolved_at is null)) j
      from staff st where st.role = 'driver') r),
    'drops', (select coalesce(jsonb_agg(jsonb_build_object('order_id', s.order_id, 'invoice_no', o.invoice_no, 'rider_id', s.rider_id,
        'lat', s.lat, 'lng', s.lng, 'address', s.address)), '[]')
      from shipments s join orders o on o.id = s.order_id where s.status = 'out'),
    'feedback', (select coalesce(jsonb_agg(x.j order by x.open desc, x.at desc), '[]') from (
      select f.needs_action and f.resolved_at is null open, f.at, jsonb_build_object(
        'id', f.id, 'at', f.at, 'source', f.source, 'rating', f.rating, 'tags', f.tags, 'kind', f.kind, 'note', f.note,
        'order_id', f.order_id, 'invoice_no', o.invoice_no, 'customer', c.name, 'rider_id', f.rider_id, 'rider', r.name,
        'logged_by', (select name from staff where id = f.logged_by), 'needs_action', f.needs_action,
        'resolved_at', f.resolved_at, 'resolution', f.resolution, 'resolved_by', (select name from staff where id = f.resolved_by)) j
      from delivery_feedback f join orders o on o.id = f.order_id left join customers c on c.id = o.customer_id
        left join staff r on r.id = f.rider_id
      where (f.needs_action and f.resolved_at is null) or f.at > now() - interval '30 days'
      order by f.at desc limit 100) x));
end $$;

-- The customer rates the drop from their tracking link, once, within 14 days of it.
create function rate_delivery(p_token uuid, p_rating int, p_tags text[] default '{}', p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o orders;
  s shipments;
begin
  if is_staff() then raise exception 'not_allowed'; end if;
  select * into o from orders where receipt_token = p_token;
  if not found then raise exception 'no_such_order'; end if;
  select * into s from shipments where order_id = o.id;
  if s.id is null or s.status <> 'delivered' then raise exception 'not_delivered_yet'; end if;
  if (select max(at) from order_events where order_id = o.id and kind = 'delivered') < now() - interval '14 days' then raise exception 'feedback_closed'; end if;
  if p_rating is null or p_rating not between 1 and 5 or not (coalesce(p_tags, '{}') <@ array['on_time', 'polite', 'careful', 'called_ahead', 'late', 'rude', 'asked_money', 'damaged', 'no_call'])
     or cardinality(coalesce(p_tags, '{}')) > 9 then raise exception 'bad_choice'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'note_too_long'; end if;
  insert into delivery_feedback (order_id, rider_id, source, rating, tags, note, needs_action)
    values (o.id, s.rider_id, 'customer', p_rating, coalesce(p_tags, '{}'), nullif(trim(p_note), ''), p_rating <= 2)
    on conflict (order_id) where rating is not null do nothing;
  if not found then raise exception 'already_rated'; end if;
end $$;

create function i_complaint(p_key text, o orders, p_kind text, p_note text, p_source text, p_by uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s shipments;
  v_seen delivery_feedback;
begin
  perform i_require_key(p_key);
  select * into v_seen from delivery_feedback where client_key = p_key;
  if found then
    if v_seen.order_id <> o.id then raise exception 'key_reused'; end if;
    return;
  end if;
  select * into s from shipments where order_id = o.id;
  if s.id is null or (s.status = 'booked' and s.tries = 0) then raise exception 'no_delivery_booked'; end if;
  if p_kind is null or p_kind not in ('late', 'rude', 'asked_money', 'damaged', 'no_call', 'never_came', 'other') then raise exception 'bad_choice'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'note_too_long'; end if;
  if (p_kind = 'other' or p_source = 'staff') and length(trim(coalesce(p_note, ''))) < 5 then raise exception 'note_required'; end if;
  insert into delivery_feedback (order_id, rider_id, source, kind, note, logged_by, client_key, needs_action)
    values (o.id, i_drop_rider(s), p_source, p_kind, nullif(trim(p_note), ''), p_by, p_key, true);
end $$;

-- The customer reports a problem: from the moment a rider has the goods (or tried) to 7 days after delivery.
create function report_delivery_problem(p_key text, p_token uuid, p_kind text, p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o orders;
begin
  if is_staff() then raise exception 'not_allowed'; end if;
  select * into o from orders where receipt_token = p_token;
  if not found then raise exception 'no_such_order'; end if;
  if (select max(at) from order_events where order_id = o.id and kind = 'delivered') < now() - interval '7 days'
     and o.goods_status = 'delivered' then raise exception 'feedback_closed'; end if;
  if not exists (select 1 from delivery_feedback where client_key = p_key)
     and (select count(*) from delivery_feedback where order_id = o.id and source = 'customer' and kind is not null) >= 3 then
    raise exception 'too_many_requests';
  end if;
  perform i_complaint(p_key, o, p_kind, p_note, 'customer', null);
end $$;

-- A complaint that came in by phone or at the counter, written down by staff.
create function log_rider_complaint(p_key text, p_order uuid, p_kind text, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array['counter', 'dispatcher']::staff_role[]);
  o orders;
begin
  select * into o from orders where id = p_order;
  if not found then raise exception 'no_such_order'; end if;
  perform i_complaint(p_key, o, p_kind, p_note, 'staff', me);
  perform i_audit(me, 'log_rider_complaint', 'order', p_order::text, jsonb_build_object('kind', p_kind));
end $$;

-- What was done about it. Written once; the rider's record keeps it.
create function resolve_feedback(p_id bigint, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array['dispatcher']::staff_role[]);
  f delivery_feedback;
begin
  select * into f from delivery_feedback where id = p_id for update;
  if not found then raise exception 'no_such_feedback'; end if;
  if not f.needs_action or f.resolved_at is not null then raise exception 'already_resolved'; end if;
  if length(trim(coalesce(p_note, ''))) < 3 or length(p_note) > 300 then raise exception 'note_required'; end if;
  update delivery_feedback set resolved_at = now(), resolved_by = me, resolution = trim(p_note) where id = p_id;
  perform i_audit(me, 'resolve_feedback', 'order', f.order_id::text, jsonb_build_object('feedback', p_id));
end $$;

-- As 25 Nov, plus what the customer may still say about the drop.
create or replace function track_order(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  o orders;
  s shipments;
  v_stage text;
  v_done timestamptz;
begin
  select * into o from orders where receipt_token = p_token;
  if not found then raise exception 'no_such_order'; end if;
  select * into s from shipments where order_id = o.id;
  v_stage := i_order_stage(o);
  v_done := (select max(at) from order_events where order_id = o.id and kind = 'delivered');
  return jsonb_build_object(
    'invoice_no', o.invoice_no, 'stage', v_stage, 'placed_at', o.created_at,
    'paid_at', case when v_stage in ('paid', 'on_the_way', 'delivered') then (select max(coalesce(p.decided_at, p.created_at)) from payments p
      where p.order_id = o.id and p.kind = 'payment' and (p.status = 'confirmed' or (p.status = 'pending' and p.method = 'pos'))) end,
    'delivered_at', case when v_stage = 'delivered' then (select max(d.created_at) from deliveries d where d.order_id = o.id) end,
    -- To the customer a card tap is paid; the second person's check is the shop's business.
    'total', o.total_kobo, 'paid', o.paid_kobo + i_pos_waiting(o.id),
    'balance', greatest(o.total_kobo - o.paid_kobo - i_pos_waiting(o.id), 0), 'on_credit', o.on_credit,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'qty', l.qty, 'unit', p.unit) order by p.name), '[]')
      from order_lines l join products p on p.id = l.product_id where l.order_id = o.id),
    'delivery', case when s.id is not null then jsonb_build_object(
      'status', s.status, 'address', s.address, 'landmark', s.landmark, 'lat', s.lat, 'lng', s.lng,
      'scheduled_on', s.scheduled_on, 'time_of_day', s.time_of_day, 'tries', s.tries,
      'rider', case when s.status = 'out' then (select split_part(name, ' ', 1) from staff where id = s.rider_id) end,
      'rider_lat', s.rider_lat, 'rider_lng', s.rider_lng, 'rider_seen_at', s.rider_seen_at,
      'code', case when s.status in ('booked', 'out') and not is_staff() then (select code from shipment_codes where shipment_id = s.id) end) end,
    'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.at, 'note', case when e.kind = 'failed' then e.note end) order by e.at), '[]')
      from order_events e where e.order_id = o.id and e.kind <> 'pin'),
    'feedback', case when s.id is not null then jsonb_build_object(
      'rating', (select rating from delivery_feedback where order_id = o.id and rating is not null),
      'can_rate', s.status = 'delivered' and v_done > now() - interval '14 days',
      'can_report', (s.status in ('out', 'delivered') or s.tries > 0) and (v_done is null or v_done > now() - interval '7 days'),
      'reports', (select count(*) from delivery_feedback where order_id = o.id and source = 'customer' and kind is not null)) end,
    'shop', (select jsonb_build_object('name', shop_name, 'phone', shop_phone) from shop_settings where id));
end $$;

-- As 25 Nov, plus who is assigned to each booked drop, and each rider's load for picking one.
create or replace function orders_board() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array['counter', 'dispatcher', 'accountant']::staff_role[]);
begin
  return jsonb_build_object(
    'orders', (select coalesce(jsonb_agg(x.j order by x.at desc), '[]') from (
      select o.created_at at, jsonb_build_object(
        'order_id', o.id, 'invoice_no', o.invoice_no, 'created_at', o.created_at, 'channel', o.channel, 'token', o.receipt_token,
        'customer', case when c.id is not null then jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone) end,
        'total', o.total_kobo, 'paid', o.paid_kobo, 'waiting', i_pos_waiting(o.id), 'on_credit', o.on_credit, 'stage', i_order_stage(o),
        'items', (select string_agg(p.name || case when l.qty <> 1 then ' × ' || rtrim(to_char(l.qty, 'FM999990.###'), '.') else '' end, ', ' order by p.name)
          from order_lines l join products p on p.id = l.product_id where l.order_id = o.id),
        'delivery', case when s.id is not null then jsonb_build_object(
          'status', s.status, 'address', s.address, 'landmark', s.landmark, 'lat', s.lat, 'lng', s.lng, 'contact_name', s.contact_name,
          'contact_phone', s.contact_phone, 'scheduled_on', s.scheduled_on, 'time_of_day', s.time_of_day, 'tries', s.tries,
          'rider', (select name from staff where id = s.rider_id), 'rider_lat', s.rider_lat, 'rider_lng', s.rider_lng, 'rider_seen_at', s.rider_seen_at,
          'assigned', case when s.status = 'booked' then (select jsonb_build_object('id', id, 'name', name) from staff where id = s.assigned_rider) end,
          'last_failed', (select e.note from order_events e where e.order_id = o.id and e.kind = 'failed' order by e.at desc limit 1),
          'override', (select e.note from order_events e where e.order_id = o.id and e.kind = 'delivered' and e.note is not null order by e.at desc limit 1)) end) j
      from orders o left join customers c on c.id = o.customer_id left join shipments s on s.order_id = o.id
      where not o.is_opening and (o.goods_status in ('waiting', 'part_delivered')
        or o.created_at > now() - interval '2 days'
        or exists (select 1 from deliveries d where d.order_id = o.id and d.created_at > now() - interval '2 days'))
      order by o.created_at desc limit 200) x),
    'riders', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'on_duty', st.on_duty_since is not null,
        'out', (select count(*) from shipments s where s.rider_id = st.id and s.status = 'out'),
        'collect', (select count(*) from shipments s join orders o on o.id = s.order_id
          where s.assigned_rider = st.id and s.status = 'booked' and o.goods_status in ('waiting', 'part_delivered')),
        'seen_at', (select max(s.rider_seen_at) from shipments s where s.rider_id = st.id and s.status = 'out')) order by st.name), '[]')
      from staff st where st.role = 'driver' and st.active));
end $$;

-- As 25 Nov, plus the assigned rider beside each order and each rider's duty, so the stock room
-- hands the goods to the right person. Still no phone numbers and no money in the stock room.
create or replace function pack_list() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me uuid := require_staff(array['storekeeper', 'dispatcher', 'counter']::staff_role[]);
  v_ready jsonb;
  v_waiting int;
begin
  with todo as (
    select o.id, o.invoice_no, o.customer_id, o.channel, o.created_on, o.created_at, o.location_id, o.on_credit, o.total_kobo,
      o.paid_kobo + coalesce((select sum(x.amount_kobo) from payments x
        where x.order_id = o.id and x.method = 'pos' and x.kind = 'payment' and x.status = 'pending'), 0) as covered
    from orders o
    where o.goods_status in ('waiting', 'part_delivered') and not o.needs_approval and not o.is_opening
      and exists (select 1 from order_lines l where l.order_id = o.id and l.delivered_qty < l.qty)
      and not exists (select 1 from shipments s where s.order_id = o.id and s.status = 'out')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'order_id', t.id, 'invoice_no', t.invoice_no, 'customer', c.name, 'channel', t.channel, 'created_on', t.created_on,
      'location_id', t.location_id, 'on_credit', t.on_credit,
      'delivery', (select jsonb_build_object('scheduled_on', s.scheduled_on, 'time_of_day', s.time_of_day, 'landmark', s.landmark, 'tries', s.tries,
          'assigned_rider', s.assigned_rider)
        from shipments s where s.order_id = t.id),
      'lines', (select jsonb_agg(jsonb_build_object(
          'product_id', l.product_id, 'sku', p.sku, 'name', p.name, 'unit', p.unit, 'tracking', p.tracking,
          'remaining', l.qty - l.delivered_qty,
          'oldest', case when p.tracking = 'serial' then (
            select coalesce(jsonb_agg(u.serial order by coalesce(u.made_on, u.received_on), u.received_on, u.serial), '[]'::jsonb)
            from (select s.serial, s.made_on, s.received_on from serial_units s
                  where s.product_id = l.product_id and s.location_id = t.location_id and s.status = 'in_stock'
                    and not exists (select 1 from shipment_serials h where h.serial_id = s.id)
                  order by coalesce(s.made_on, s.received_on), s.received_on, s.serial
                  limit least(ceil(l.qty - l.delivered_qty)::int + 2, 20)) u) end)
          order by p.name)
        from order_lines l join products p on p.id = l.product_id
        where l.order_id = t.id and l.delivered_qty < l.qty))
      order by t.created_at), '[]'::jsonb)
    into v_ready
    from todo t left join customers c on c.id = t.customer_id
    where t.on_credit or t.covered >= t.total_kobo;
  select count(*) into v_waiting from (
    select 1 from orders o
    where o.goods_status in ('waiting', 'part_delivered') and not o.needs_approval and not o.is_opening and not o.on_credit
      and o.paid_kobo + coalesce((select sum(x.amount_kobo) from payments x
        where x.order_id = o.id and x.method = 'pos' and x.kind = 'payment' and x.status = 'pending'), 0) < o.total_kobo
  ) w;
  return jsonb_build_object('ready', v_ready, 'waiting_for_money', v_waiting,
    'riders', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'on_duty', on_duty_since is not null) order by name), '[]')
      from staff where role = 'driver' and active));
end $$;

grant execute on function add_staff(text, staff_role, text, text, text, text, numeric) to authenticated;
grant execute on function save_staff_details(uuid, text, text, text) to authenticated;
grant execute on function new_sign_in_link(uuid) to authenticated;
grant execute on function join_preview(uuid) to anon, authenticated;
grant execute on function claim_join(uuid, text) to anon, authenticated;
grant execute on function assign_rider(uuid, uuid) to authenticated;
grant execute on function set_on_duty(boolean) to authenticated;
grant execute on function rider_day() to authenticated;
grant execute on function riders_board() to authenticated;
grant execute on function rate_delivery(uuid, int, text[], text) to anon, authenticated;
grant execute on function report_delivery_problem(text, uuid, text, text) to anon, authenticated;
grant execute on function log_rider_complaint(text, uuid, text, text) to authenticated;
grant execute on function resolve_feedback(bigint, text) to authenticated;
