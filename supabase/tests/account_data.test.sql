-- B8.8: account data — export (own rows only, secrets left out, event, demo refused, users cannot call it),
-- expired-export listing, deletion (cascade, audit, other user untouched). Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;
grant usage on schema extensions to anon, authenticated;
select plan(16);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at) values
 ('00000000-0000-4000-b880-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b88a@test.invalid', '{}', false, now(), now()),
 ('00000000-0000-4000-b880-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b88b@test.invalid', '{}', false, now(), now()),
 ('00000000-0000-4000-b880-00000000000c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', null, '{}', true, now(), now());
insert into core.devices (id, user_id, label, platform, app_version, security_level, unlock_method, push_token, push_enabled,
                          auth_session_id) values
 ('00000000-0000-4000-b880-0000000000e1', '00000000-0000-4000-b880-00000000000a', 'Tecno Spark 50', 'android', '0.1.0', 'strong', 'biometric_strong', 'ExponentPushToken[b88-1]', true, null),
 ('00000000-0000-4000-b880-0000000000e9', '00000000-0000-4000-b880-00000000000b', 'Other', 'android', '0.1.0', 'strong', 'biometric_strong', null, false, null);
insert into core.debts (id, user_id, name, currency, principal_minor, balance_minor)
values ('00000000-0000-4000-b880-0000000000d1', '00000000-0000-4000-b880-00000000000a', 'Prêt moto', 'XOF', 900000, 600000);
insert into core.debts (id, user_id, name, currency, principal_minor, balance_minor)
values ('00000000-0000-4000-b880-0000000000d9', '00000000-0000-4000-b880-00000000000b', 'Autre', 'XOF', 1000, 1000);

-- users cannot call the service functions
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b880-00000000000a","role":"authenticated"}';
select throws_ok($$select api.export_data('00000000-0000-4000-b880-00000000000b')$$, '42501', null,
                 'export_data: not callable by users');
select throws_ok($$select api.account_delete('00000000-0000-4000-b880-00000000000b')$$, '42501', null,
                 'account_delete: not callable by users');
reset role;

create temp table x as select api.export_data('00000000-0000-4000-b880-00000000000a') as d;
select is((select d ->> 'format' from x), 'goldenpiece-export', 'export: format tag');
select is((select d ->> 'email' from x), 'b88a@test.invalid', 'export: e-mail');
select is((select jsonb_array_length(d -> 'debts') from x), 1, 'export: own debts only');
select is((select d -> 'debts' -> 0 ->> 'name' from x), 'Prêt moto', 'export: debt row');
select is((select jsonb_array_length(d -> 'devices') from x), 1, 'export: own devices only');
select ok((select not (d -> 'devices' -> 0 ? 'push_token') and not (d -> 'devices' -> 0 ? 'auth_session_id') from x),
          'export: push token and session id left out');
select ok((select not (d::text like '%b880-00000000000b%') from x), 'export: nothing of the other user');
select is((select count(*)::int from core.security_events where user_id = '00000000-0000-4000-b880-00000000000a' and type = 'export'),
          1, 'export: security event');
select throws_ok($$select api.export_data('00000000-0000-4000-b880-00000000000c')$$, 'PGRST', null, 'export: demo refused');
select ok(api.export_expired(24) is not null, 'export_expired: answers a list');

select is(api.account_delete('00000000-0000-4000-b880-00000000000a') ->> 'deleted', 'true', 'delete: done');
select is((select count(*)::int from core.profiles where user_id = '00000000-0000-4000-b880-00000000000a')
          + (select count(*)::int from core.debts where user_id = '00000000-0000-4000-b880-00000000000a')
          + (select count(*)::int from core.devices where user_id = '00000000-0000-4000-b880-00000000000a'),
          0, 'delete: profile, debts, devices gone (cascade)');
select is((select count(*)::int from core.debts where user_id = '00000000-0000-4000-b880-00000000000b'), 1,
          'delete: other user untouched');
select is((select count(*)::int from ops.audit_log where action = 'account.delete'
           and target = '00000000-0000-4000-b880-00000000000a'), 1, 'delete: audit row kept');

select * from finish();
rollback;
