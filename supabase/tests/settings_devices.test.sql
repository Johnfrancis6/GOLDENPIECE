-- B8.7: connected devices (B23) — list (current first, revoked hidden), device_status, revoke one
-- (push token cleared, auth session ended, event), revoke others (current kept), other user refused,
-- bootstrap.created_at. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;
grant usage on schema extensions to anon, authenticated;
select plan(15);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at) values
 ('00000000-0000-4000-b870-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b87a@test.invalid', '{}', false, now(), now()),
 ('00000000-0000-4000-b870-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b87b@test.invalid', '{}', false, now(), now());
insert into auth.sessions (id, user_id, created_at, updated_at) values
 ('00000000-0000-4000-b870-0000000005e1', '00000000-0000-4000-b870-00000000000a', now(), now()),
 ('00000000-0000-4000-b870-0000000005e2', '00000000-0000-4000-b870-00000000000a', now(), now()),
 ('00000000-0000-4000-b870-0000000005e3', '00000000-0000-4000-b870-00000000000a', now(), now());
insert into core.devices (id, user_id, label, platform, app_version, security_level, unlock_method, push_token, push_enabled,
                          last_seen_at, auth_session_id) values
 ('00000000-0000-4000-b870-0000000000e1', '00000000-0000-4000-b870-00000000000a', 'Tecno Spark 50', 'android', '0.1.0', 'strong', 'biometric_strong', null, false, now() - interval '2 days', null),
 ('00000000-0000-4000-b870-0000000000e2', '00000000-0000-4000-b870-00000000000a', 'Itel A70', 'android', '0.1.0', 'strong', 'biometric_strong', 'ExponentPushToken[b87-2]', true, now() - interval '1 hour', '00000000-0000-4000-b870-0000000005e2'),
 ('00000000-0000-4000-b870-0000000000e3', '00000000-0000-4000-b870-00000000000a', null, 'android', '0.1.0', 'weak', 'device_secret', null, false, now() - interval '3 days', '00000000-0000-4000-b870-0000000005e3'),
 ('00000000-0000-4000-b870-0000000000e9', '00000000-0000-4000-b870-00000000000b', 'Other', 'android', '0.1.0', 'strong', 'biometric_strong', null, false, now(), null);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b870-00000000000a","role":"authenticated","session_id":"00000000-0000-4000-b870-0000000005e1"}';
select is(api.device_status('00000000-0000-4000-b870-0000000000e1') ->> 'revoked', 'false', 'status: current device not revoked');
select is(jsonb_array_length(api.list_devices('00000000-0000-4000-b870-0000000000e1') -> 'devices'), 3, 'list: own devices only');
select is(api.list_devices('00000000-0000-4000-b870-0000000000e1') -> 'devices' -> 0 ->> 'id',
          '00000000-0000-4000-b870-0000000000e1', 'list: current device first');
select is(api.list_devices('00000000-0000-4000-b870-0000000000e1') -> 'devices' -> 1 ->> 'model', 'Itel A70',
          'list: then by last activity');
select is(api.list_devices('00000000-0000-4000-b870-0000000000e1') -> 'devices' -> 2 ->> 'model', 'android',
          'list: no label → platform');
select throws_ok($$select api.revoke_device('00000000-0000-4000-b870-0000000000e9', '00000000-0000-4000-b870-0000000000e1')$$,
                 'PGRST', null, 'other user''s device refused');
select is(api.revoke_device('00000000-0000-4000-b870-0000000000e2', '00000000-0000-4000-b870-0000000000e1') ->> 'ok', 'true',
          'revoke one device');
reset role;
select is((select push_token from core.devices where id = '00000000-0000-4000-b870-0000000000e2'), null, 'revoked: push token cleared');
select is((select count(*)::int from auth.sessions where id = '00000000-0000-4000-b870-0000000005e2'), 0, 'revoked: its auth session ended');
select is((select count(*)::int from core.security_events where user_id = '00000000-0000-4000-b870-00000000000a' and type = 'device_revoked'), 1,
          'revoked: security event');
set local role authenticated;
select is(jsonb_array_length(api.list_devices('00000000-0000-4000-b870-0000000000e1') -> 'devices'), 2, 'list: revoked device hidden');
select is(api.revoke_other_devices('00000000-0000-4000-b870-0000000000e1') ->> 'revoked', '1', 'sign out everywhere: the other device');
reset role;
select is((select array_agg(id::text order by id) from auth.sessions where user_id = '00000000-0000-4000-b870-00000000000a'),
          array['00000000-0000-4000-b870-0000000005e1'], 'sign out everywhere: only this session left');
set local role authenticated;
select is(api.device_status('00000000-0000-4000-b870-0000000000e3') ->> 'revoked', 'true', 'status: a revoked device learns it');
select ok((api.bootstrap(null) -> 'data' -> 'profile' ->> 'created_at') is not null
          and (api.bootstrap(null) -> 'data' -> 'profile' ->> 'concentration_threshold_pct') is not null, 'bootstrap: created_at + threshold');
reset role;

select * from finish();
rollback;
