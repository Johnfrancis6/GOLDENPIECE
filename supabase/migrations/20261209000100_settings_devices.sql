-- B8.7: Settings (S7) server side — connected devices (B23) and remote sign-out.
--  * core.devices.auth_session_id: the Supabase auth session the device last used
--    (JWT claim `session_id`), so revoking a device also ends its refresh token.
--  * api.list_devices(p_current)   → {devices[{id, model, last_active_at, first_seen_at, is_current}]}
--  * api.device_status(p_device_id) → {revoked}; also refreshes last_seen_at and the session link.
--  * api.revoke_device(p_device_id, p_current) → own device; revoked_at, push token cleared,
--    auth session deleted, security event `device_revoked`.
--  * api.revoke_other_devices(p_current) → "Se déconnecter partout": every other device and every
--    other auth session of the user; security event `sign_out_all`.
--  * bootstrap.profile.created_at (S7 profile card "Compte créé le {date}") and
--    concentration_threshold_pct (S7 "Seuil de concentration" value).

alter table core.devices add column if not exists auth_session_id uuid;

create or replace function core.jwt_session_id() returns uuid
language sql stable set search_path = '' as $$
  select case when (auth.jwt() ->> 'session_id') ~ '^[0-9a-f-]{36}$' then (auth.jwt() ->> 'session_id')::uuid end
$$;

create function api.device_status(p_device_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_owner uuid; v_revoked timestamptz;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select user_id, revoked_at into v_owner, v_revoked from core.devices where id = p_device_id;
  if v_owner is null then return jsonb_build_object('revoked', false, 'known', false); end if;
  if v_owner <> uid then perform core.api_error('FORBIDDEN', 'device.other_user'); end if;
  if v_revoked is null then
    update core.devices set last_seen_at = now(), auth_session_id = coalesce(core.jwt_session_id(), auth_session_id)
    where id = p_device_id;
  end if;
  return jsonb_build_object('revoked', v_revoked is not null, 'known', true);
end $$;

create function api.list_devices(p_current uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('devices', coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'model', coalesce(nullif(d.label, ''), d.platform), 'platform', d.platform,
           'last_active_at', d.last_seen_at, 'first_seen_at', d.created_at,
           'approx_city', null, 'is_current', d.id = p_current)
         order by (d.id = p_current) desc, d.last_seen_at desc), '[]'::jsonb))
  from core.devices d
  where d.user_id = auth.uid() and d.revoked_at is null
$$;

create function api.revoke_device(p_device_id uuid, p_current uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d core.devices;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select * into d from core.devices where id = p_device_id for update;
  if d.id is null or d.user_id <> uid then perform core.api_error('NOT_FOUND', 'device.unknown'); end if;
  if d.revoked_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  update core.devices set revoked_at = now(), push_token = null, push_enabled = false where id = p_device_id;
  -- the current device signs out locally (its own session ends with signOut); others lose their refresh token
  if d.auth_session_id is not null and p_device_id is distinct from p_current
     and d.auth_session_id is distinct from core.jwt_session_id() then
    delete from auth.sessions where id = d.auth_session_id and user_id = uid;
  end if;
  insert into core.security_events (user_id, device_id, type, source, details)
  values (uid, p_current, 'device_revoked', 'app',
          jsonb_build_object('device_id', p_device_id, 'self', p_device_id = p_current));
  return jsonb_build_object('ok', true, 'already', false);
end $$;

create function api.revoke_other_devices(p_current uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); n int; v_sid uuid := core.jwt_session_id(); v_sessions int := 0;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  if not ops.rate_limit('revoke_all:' || uid, 10, 3600) then
    perform core.api_error('RATE_LIMITED', 'rate_limited', 3600);
  end if;
  update core.devices set revoked_at = now(), push_token = null, push_enabled = false
  where user_id = uid and revoked_at is null and id is distinct from p_current;
  get diagnostics n = row_count;
  if v_sid is not null then
    delete from auth.sessions where user_id = uid and id <> v_sid;
    get diagnostics v_sessions = row_count;
  end if;
  insert into core.security_events (user_id, device_id, type, source, details)
  values (uid, p_current, 'sign_out_all', 'app', jsonb_build_object('devices', n, 'sessions', v_sessions));
  return jsonb_build_object('ok', true, 'revoked', n);
end $$;

-- register_device also records the auth session (a device signed in again after a revoke keeps its row revoked:
-- the phone gets a new device id on reinstall / sign-in, see app `deviceId`)
create or replace function api.register_device(
  p_device_id uuid, p_platform text, p_app_version text, p_security_level text, p_unlock_method text,
  p_label text default null, p_os_version text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_owner uuid; v_revoked timestamptz; v_others int;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select user_id, revoked_at into v_owner, v_revoked from core.devices where id = p_device_id;
  if v_owner is not null and v_owner <> uid then perform core.api_error('FORBIDDEN', 'device.other_user'); end if;
  if v_revoked is not null then perform core.api_error('FORBIDDEN', 'device.revoked'); end if;
  if v_owner is not null then
    update core.devices set platform = p_platform, app_version = p_app_version, security_level = p_security_level,
      unlock_method = p_unlock_method, label = coalesce(p_label, label), os_version = coalesce(p_os_version, os_version),
      last_seen_at = now(), auth_session_id = coalesce(core.jwt_session_id(), auth_session_id)
    where id = p_device_id;
    return jsonb_build_object('new_device', false);
  end if;
  select count(*) into v_others from core.devices where user_id = uid and revoked_at is null;
  insert into core.devices (id, user_id, label, platform, os_version, app_version, security_level, unlock_method, auth_session_id)
  values (p_device_id, uid, p_label, p_platform, p_os_version, p_app_version, p_security_level, p_unlock_method,
          core.jwt_session_id());
  insert into core.security_events (user_id, device_id, type, source, details)
  values (uid, p_device_id, 'new_device', 'server',
          jsonb_build_object('first_device', v_others = 0, 'security_level', p_security_level));
  return jsonb_build_object('new_device', true);
exception when check_violation then
  perform core.api_error('INVALID', 'device.invalid');
end $$;

-- bootstrap: + profile.created_at
create or replace function api.bootstrap(p_etag text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v jsonb;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select jsonb_build_object(
    'profile', jsonb_build_object('language', p.language, 'country', p.country, 'timezone', p.timezone,
       'ref_currency', p.ref_currency, 'risk_profile', p.risk_profile, 'first_name', p.first_name,
       'hide_amounts_in_push', p.hide_amounts_in_push, 'data_saver', p.data_saver,
       'lock_delay_s', p.lock_delay_s, 'notif_prefs', p.notif_prefs,
       'is_demo', p.is_anonymous, 'demo_persona', p.demo_persona, 'row_version', p.row_version,
       'created_at', p.created_at, 'concentration_threshold_pct', p.concentration_threshold_pct),
    'min_version', (select value from ops.app_config where key = 'min_version'),
    'learning', coalesce((select jsonb_build_object('active', l.active, 'days', l.days, 'ops', l.ops_count)
                          from analytics.learning_status l where l.user_id = uid),
                         '{"active": false, "days": 0, "ops": 0}'::jsonb),
    'consents_current', coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'granted', c.granted,
                                   'text_version', c.text_version, 'at', c.at) order by c.kind)
                                  from (select distinct on (kind) kind, granted, text_version, at
                                        from core.consents where user_id = uid order by kind, at desc, id desc) c),
                                 '[]'::jsonb),
    'questionnaire', coalesce((select jsonb_object_agg(q.section, jsonb_build_object('version', q.version,
                                 'updated_at', q.updated_at)) from core.questionnaire q where q.user_id = uid),
                              '{}'::jsonb),
    'card', (select jsonb_build_object('brand', k.brand, 'last4', k.last4, 'bank_name', b.name)
             from core.cards k left join ref.banks b on b.id = k.bank_id where k.user_id = uid),
    'devices_count', (select count(*) from core.devices d where d.user_id = uid and d.revoked_at is null),
    'flags', coalesce((select value from ops.app_config where key = 'flags'), '{}'::jsonb))
  into v
  from core.profiles p where p.user_id = uid;
  if v is null then perform core.api_error('NOT_FOUND', 'profile.missing'); end if;
  return core.envelope(p_etag, v);
end $$;

revoke execute on function core.jwt_session_id(), api.device_status(uuid), api.list_devices(uuid),
  api.revoke_device(uuid, uuid), api.revoke_other_devices(uuid) from public, anon;
grant execute on function core.jwt_session_id() to authenticated;
grant execute on function api.device_status(uuid), api.list_devices(uuid), api.revoke_device(uuid, uuid),
  api.revoke_other_devices(uuid) to authenticated;
grant execute on function api.register_device(uuid, text, text, text, text, text, text), api.bootstrap(text) to authenticated;
