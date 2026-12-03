-- 0004_ribo.sql — Ribo Discord bot: requests, revisions, audit, config, uploads,
-- and the atomic publish function.
--
-- Run in the Supabase SQL editor AFTER 0003_site_links.sql.
-- Touches nothing that exists: no existing table, policy or function changes.
-- These tables are service-role only: RLS is enabled with no policies and all
-- privileges are revoked from anon/authenticated. The bot authorizes every
-- action itself against Discord roles before using its service-role access.

-- ============================================================ requests
create table public.ribo_requests (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,  -- short human id: #R-0042
  kind text not null check (kind in ('create','update','delete','set_current','reorder','batch')),
  content_type text not null check (content_type in
    ('events','team_members','testimonials','gallery_albums','gallery_photos',
     'faq_items','partners','linked_events','stats','site_links','mixed')),
  target_id uuid,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in
    ('draft','pending','under_review','changes_requested','approved',
     'published','failed','rejected','cancelled')),
  revision int not null default 1,
  requester_discord_id text not null,
  requester_tag text not null,
  guild_id text not null,
  review_channel_id text,
  review_message_id text,
  reviewer_discord_id text,
  review_note text,
  published_row_id uuid,
  publish_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ribo_requests_status on public.ribo_requests (status);
create index ribo_requests_requester on public.ribo_requests (requester_discord_id, created_at desc);

create trigger touch_ribo_requests before update on public.ribo_requests
  for each row execute function public.touch_updated_at();

-- ============================================================ revisions
-- Archive of superseded payloads: written when a requester resubmits after
-- "changes requested". The current payload always lives on the request row.
create table public.ribo_request_revisions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.ribo_requests (id) on delete cascade,
  revision int not null,
  payload jsonb not null,
  change_note text,
  created_at timestamptz not null default now(),
  unique (request_id, revision)
);

-- ============================================================ audit (append-only)
-- request_id has no FK on purpose: the append-only trigger below would block
-- an ON DELETE SET NULL, and audit rows must outlive everything anyway.
create table public.ribo_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_discord_id text,
  action text not null,
  request_id uuid,
  details jsonb not null default '{}'::jsonb
);

create index ribo_audit_request on public.ribo_audit_log (request_id, at desc);

create or replace function public.ribo_audit_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'ribo_audit_log is append-only';
end
$$;

create trigger ribo_audit_no_update before update or delete on public.ribo_audit_log
  for each row execute function public.ribo_audit_immutable();

-- ============================================================ config
create table public.ribo_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create trigger touch_ribo_config before update on public.ribo_config
  for each row execute function public.touch_updated_at();

insert into public.ribo_config (key, value) values
  ('roles', '{"member":[],"submitter":[],"reviewer":[],"admin":[],"superadmin":[]}'::jsonb),
  ('settings', '{"auto_publish":true,"max_photos":10,"max_upload_mb":20,"max_open_requests_per_user":5,"batch_max_items":15}'::jsonb),
  ('digest', '{"enabled":true,"hour":9,"timezone":"America/Vancouver","last_sent":null}'::jsonb)
on conflict (key) do nothing;

-- ============================================================ uploads
-- Tracks every file the bot puts in Storage: dedupe by content hash, staging
-- vs final location, and orphan cleanup for rejected/cancelled requests.
create table public.ribo_uploads (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.ribo_requests (id) on delete set null,
  sha256 text not null,
  variant text not null,
  bucket text not null check (bucket in ('people','photos')),
  path text not null,
  url text not null,
  staged boolean not null default true,
  created_at timestamptz not null default now(),
  unique (bucket, path)
);

create index ribo_uploads_hash on public.ribo_uploads (sha256);
create index ribo_uploads_request on public.ribo_uploads (request_id);

-- ============================================================ lock down
alter table public.ribo_requests enable row level security;
alter table public.ribo_request_revisions enable row level security;
alter table public.ribo_audit_log enable row level security;
alter table public.ribo_config enable row level security;
alter table public.ribo_uploads enable row level security;

revoke all on public.ribo_requests, public.ribo_request_revisions,
  public.ribo_audit_log, public.ribo_config, public.ribo_uploads
  from anon, authenticated;

-- ============================================================ atomic publish
-- Executes an ordered write plan and flips the request to 'published' in ONE
-- transaction. The request row lock serializes concurrent approvals; a repeat
-- call on a published request is a no-op returning the recorded row id, which
-- makes Discord button retries safe.
--
-- writes: jsonb array, each element one of
--   {"op":"insert","table":t,"row":{...},"sort":"append"|"prepend"?,"capture":name?,"album_ref":name?}
--   {"op":"update","table":t,"id":uuid,"row":{...}}
--   {"op":"delete","table":t,"id":uuid}
--   {"op":"clear_current","table":"events"}
--   {"op":"reorder","table":t,"id":uuid,"position":n,"scope":{"column":c,"value":v}?}
create or replace function public.ribo_publish_request(req_id uuid, writes jsonb, actor text default null)
returns uuid
language plpgsql
as $$
declare
  req public.ribo_requests%rowtype;
  w jsonb;
  op text;
  tbl text;
  row_data jsonb;
  cols text;
  new_id uuid;
  first_id uuid;
  captured jsonb := '{}'::jsonb;
  allowed constant text[] := array[
    'events','team_members','testimonials','gallery_albums','gallery_photos',
    'faq_items','partners','linked_events','stats','site_links'];
  next_sort int;
  target uuid;
  pos int;
  scope_col text;
  scope_val text;
  ids uuid[];
  n int;
  i int;
begin
  select * into req from public.ribo_requests where id = req_id for update;
  if not found then
    raise exception 'request % not found', req_id;
  end if;
  if req.status = 'published' then
    return req.published_row_id;
  end if;
  if req.status not in ('approved','failed') then
    raise exception 'request % has status %, publish needs approved or failed', req_id, req.status;
  end if;

  for w in select * from jsonb_array_elements(coalesce(writes, '[]'::jsonb)) loop
    op := w->>'op';
    tbl := w->>'table';
    if tbl is null or not (tbl = any(allowed)) then
      raise exception 'table % is not publishable', coalesce(tbl, '(null)');
    end if;

    if op = 'insert' then
      row_data := w->'row';
      if w ? 'album_ref' then
        if not (captured ? (w->>'album_ref')) then
          raise exception 'album_ref % was never captured', w->>'album_ref';
        end if;
        row_data := row_data || jsonb_build_object('album_id', captured->>(w->>'album_ref'));
      end if;
      if w->>'sort' = 'append' then
        if tbl = 'gallery_photos' and (row_data ? 'album_id') then
          execute format('select coalesce(max(sort_order),0)+1 from public.%I where album_id = $1', tbl)
            using (row_data->>'album_id')::uuid into next_sort;
        else
          execute format('select coalesce(max(sort_order),0)+1 from public.%I', tbl) into next_sort;
        end if;
        row_data := row_data || jsonb_build_object('sort_order', next_sort);
      elsif w->>'sort' = 'prepend' then
        -- The site shows these tables in stored order with the newest first,
        -- so new rows go on top without renumbering anything.
        execute format('select coalesce(min(sort_order),1)-1 from public.%I', tbl) into next_sort;
        row_data := row_data || jsonb_build_object('sort_order', next_sort);
      end if;
      select string_agg(quote_ident(k), ',') into cols from jsonb_object_keys(row_data) as k;
      if cols is null then
        raise exception 'insert into % has no columns', tbl;
      end if;
      execute format(
        'insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) returning id',
        tbl, cols, cols, tbl)
        using row_data into new_id;
      if w ? 'capture' then
        captured := captured || jsonb_build_object(w->>'capture', new_id::text);
      end if;
      if first_id is null then first_id := new_id; end if;

    elsif op = 'update' then
      target := (w->>'id')::uuid;
      row_data := w->'row';
      select string_agg(quote_ident(k), ',') into cols from jsonb_object_keys(row_data) as k;
      if cols is null then
        raise exception 'update on % changes no columns', tbl;
      end if;
      execute format(
        'update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where id = $2',
        tbl, cols, cols, tbl)
        using row_data, target;
      get diagnostics n = row_count;
      if n = 0 then
        raise exception 'row % no longer exists in %', target, tbl;
      end if;
      if first_id is null then first_id := target; end if;

    elsif op = 'delete' then
      target := (w->>'id')::uuid;
      execute format('delete from public.%I where id = $1', tbl) using target;
      get diagnostics n = row_count;
      if n = 0 then
        raise exception 'row % no longer exists in %', target, tbl;
      end if;

    elsif op = 'clear_current' then
      if tbl <> 'events' then
        raise exception 'clear_current only applies to events';
      end if;
      update public.events set is_current = false where is_current;

    elsif op = 'reorder' then
      target := (w->>'id')::uuid;
      pos := (w->>'position')::int;
      scope_col := w->'scope'->>'column';
      scope_val := w->'scope'->>'value';
      if scope_col is not null then
        if scope_col <> 'album_id' then
          raise exception 'reorder scope % is not allowed', scope_col;
        end if;
        execute format('select array_agg(id order by sort_order, id) from public.%I where %I = $1', tbl, scope_col)
          using scope_val::uuid into ids;
      else
        execute format('select array_agg(id order by sort_order, id) from public.%I', tbl) into ids;
      end if;
      if ids is null or array_position(ids, target) is null then
        raise exception 'row % not found for reorder in %', target, tbl;
      end if;
      ids := array_remove(ids, target);
      n := coalesce(array_length(ids, 1), 0);
      if pos < 1 then pos := 1; end if;
      if pos > n + 1 then pos := n + 1; end if;
      ids := ids[1:pos-1] || target || ids[pos:];
      for i in 1..array_length(ids, 1) loop
        execute format('update public.%I set sort_order = $1 where id = $2', tbl) using i, ids[i];
      end loop;
      if first_id is null then first_id := target; end if;

    else
      raise exception 'unknown op %', coalesce(op, '(null)');
    end if;
  end loop;

  update public.ribo_requests
    set status = 'published',
        published_row_id = coalesce(first_id, req.target_id),
        publish_error = null,
        reviewer_discord_id = coalesce(actor, reviewer_discord_id)
    where id = req_id;

  insert into public.ribo_audit_log (actor_discord_id, action, request_id, details)
    values (actor, 'publish.ok', req_id, jsonb_build_object('ops', jsonb_array_length(coalesce(writes, '[]'::jsonb))));

  return coalesce(first_id, req.target_id);
end
$$;

revoke execute on function public.ribo_publish_request(uuid, jsonb, text) from public, anon, authenticated;
