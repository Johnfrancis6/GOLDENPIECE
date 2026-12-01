-- B8.6: push (design N, API.md §2.10 / §3). Token registration, the `cancel` data message
-- (design N §4 / §9: answered → notification 1 cancelled on every device), dead tokens dropped
-- after Expo reports them, and the push latency measured from the triggering event
-- (push_log.created_at, CHAIN_LOG B5 defect) instead of the alert's creation.

-- ── token registration (app, after the in-context permission) ───────────
create function api.register_push_token(p_device_id uuid, p_token text, p_enabled boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_owner uuid; v_revoked timestamptz;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  if p_token is not null and (length(p_token) not between 10 and 300 or p_token !~ '^[A-Za-z0-9_:\[\]\-]+$') then
    perform core.api_error('INVALID', 'push.token');
  end if;
  select user_id, revoked_at into v_owner, v_revoked from core.devices where id = p_device_id;
  if v_owner is null then perform core.api_error('NOT_FOUND', 'device.unknown'); end if;
  if v_owner <> uid then perform core.api_error('FORBIDDEN', 'device.other_user'); end if;
  if v_revoked is not null then perform core.api_error('FORBIDDEN', 'device.revoked'); end if;
  -- a token belongs to one device (reinstall / account switch on the same phone)
  if p_token is not null then
    update core.devices set push_token = null, push_enabled = false
     where push_token = p_token and id <> p_device_id;
  end if;
  update core.devices set push_token = p_token,
         push_enabled = p_token is not null and coalesce(p_enabled, true), last_seen_at = now()
   where id = p_device_id;
  return jsonb_build_object('ok', true, 'push_enabled', p_token is not null and coalesce(p_enabled, true));
end $$;

-- ── Edge `notify`: Expo said DeviceNotRegistered → forget those tokens ────
create function api.notify_drop_tokens(p_tokens text[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update core.devices set push_token = null, push_enabled = false where push_token = any(p_tokens);
  get diagnostics n = row_count;
  return n;
end $$;

-- ── queue: `cancel` has its own tiny payload (no copy, no personal data) ──
create or replace function ops.notify(p_alert uuid, p_type text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_payload jsonb; v_user uuid; p core.profiles; v_ch text;
  v_status text := 'queued'; v_id bigint; v_local timestamp;
begin
  v_payload := case when p_type = 'cancel'
    then jsonb_build_object('type', 'cancel', 'channel', 'security', 'alert_id', p_alert, 'silent', true, 'sent_at', now())
    else ops.notify_payload(p_alert, p_type) end;
  select user_id into v_user from core.alerts where id = p_alert;
  select * into p from core.profiles where user_id = v_user;
  v_ch := v_payload ->> 'channel';
  v_local := now() at time zone p.timezone;
  if v_ch <> 'security' then
    if coalesce((p.notif_prefs ->> v_ch)::boolean, v_ch = 'budgets') is false then
      v_status := 'skipped_pref';
    elsif exists (select 1 from ops.push_log where user_id = v_user and channel = v_ch
                    and status in ('queued', 'sent', 'stub', 'held')
                    and (created_at at time zone p.timezone)::date = v_local::date) then
      v_status := 'skipped_daily';
    elsif extract(hour from v_local) >= 22 or extract(hour from v_local) < 7 then
      v_status := 'held';
    end if;
  end if;
  insert into ops.push_log (user_id, alert_id, kind, type, channel, status, payload, sent_at)
  values (v_user, p_alert, p_type, p_type, v_ch, v_status, v_payload, now())
  returning id into v_id;
  if v_status = 'queued' then perform ops.notify_dispatch(v_id); end if;
  return v_id;
end $$;

-- ── triggers: "Oui, c'est moi" (or answered elsewhere) cancels 1 / 2 everywhere ──
create or replace function core.alerts_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_type text;
begin
  if tg_op = 'INSERT' then
    v_type := case
      when new.kind in ('anomaly', 'fraud') and new.band = 'ask' then 'confirm'
      when new.kind in ('anomaly', 'fraud') and new.band = 'bank' then 'alerted'
      when new.kind = 'concentration' then 'conc'
      when new.kind = 'learning_done' then 'learning'
      when new.kind = 'budget' then case when coalesce((new.reasons -> 0 -> 'params' ->> 'pct')::int, 80) >= 100
                                         then 'budget100' else 'budget80' end end;
  elsif new.status is distinct from old.status then
    v_type := case
      when new.status = 'escalated' and old.status = 'awaiting_user' then 'alerted'
      when new.status = 'decided_legit' then 'legit'
      when new.status = 'decided_fraud' then 'fraud'
      when old.status = 'awaiting_user' and new.status in ('confirmed_by_user', 'closed') then 'cancel' end;
  end if;
  if v_type is not null then perform ops.notify(new.id, v_type); end if;
  return null;
end $$;

-- ── latency (BUILD_PLAN B8 "event → push ≤ 5 s p95"): from the queued row, not the alert ──
create function ops.push_latency(p_since timestamptz default now() - interval '24 hours')
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'n', count(*),
    'p50_ms', round((percentile_cont(0.5) within group (order by extract(epoch from sent_at - created_at)) * 1000)::numeric),
    'p95_ms', round((percentile_cont(0.95) within group (order by extract(epoch from sent_at - created_at)) * 1000)::numeric),
    'max_ms', round((max(extract(epoch from sent_at - created_at)) * 1000)::numeric),
    'by_status', (select jsonb_object_agg(status, c) from (select status, count(*) c from ops.push_log
                   where created_at >= p_since group by status) s))
  from ops.push_log
  where created_at >= p_since and status in ('sent', 'stub', 'no_token', 'skipped_demo', 'failed')
$$;

revoke execute on function api.register_push_token(uuid, text, boolean), api.notify_drop_tokens(text[]),
  ops.push_latency(timestamptz) from public, anon;
grant execute on function api.register_push_token(uuid, text, boolean) to authenticated;
grant execute on function api.notify_drop_tokens(text[]), ops.push_latency(timestamptz) to service_role;
