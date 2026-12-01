-- B8.6: push — api.register_push_token (own device, token moves between devices, invalid token,
-- other user's / revoked device), cancel queued when a 40-70 alert is answered "me", no cancel
-- for the bank band, notify_get returns the tokens, dead tokens dropped, latency function.
-- Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;
grant usage on schema extensions to anon, authenticated;
select plan(16);
alter table core.transactions alter column value_date set default current_date;   -- fixtures only (rolled back)

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at) values
 ('00000000-0000-4000-b860-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b86a@test.invalid', '{}', false, now(), now()),
 ('00000000-0000-4000-b860-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b86b@test.invalid', '{}', false, now(), now());
insert into core.devices (id, user_id, platform, app_version, security_level, unlock_method) values
 ('00000000-0000-4000-b860-0000000000e1', '00000000-0000-4000-b860-00000000000a', 'android', '0.1.0', 'strong', 'biometric_strong'),
 ('00000000-0000-4000-b860-0000000000e2', '00000000-0000-4000-b860-00000000000a', 'android', '0.1.0', 'strong', 'biometric_strong'),
 ('00000000-0000-4000-b860-0000000000e3', '00000000-0000-4000-b860-00000000000b', 'android', '0.1.0', 'strong', 'biometric_strong');
insert into core.accounts (id, user_id, kind, provider_account_id, display_name, institution, currency, balance_minor, balance_at)
values ('00000000-0000-4000-b860-0000000000a1', '00000000-0000-4000-b860-00000000000a', 'bank', 'x', 'Compte courant',
        'banque_baobab', 'XOF', 500000, now());
insert into core.transactions (id, user_id, account_id, provider_entry_id, status, cdt_dbt_ind, amount_minor, currency,
                               booking_ts, cp_name, cp_key, category_id, category_source)
values ('00000000-0000-4000-b860-0000000000f1', '00000000-0000-4000-b860-00000000000a', '00000000-0000-4000-b860-0000000000a1',
        'b86-1', 'BOOK', 'DBIT', 180000, 'XOF', now() - interval '1 hour', 'Awa Koné', 'n:awa kone', 'transfers.family', 'keyword');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b860-00000000000a","role":"authenticated"}';
select is(api.register_push_token('00000000-0000-4000-b860-0000000000e1', 'ExponentPushToken[abc-123]') ->> 'push_enabled',
          'true', 'own device: token registered, push on');
select throws_ok($$select api.register_push_token('00000000-0000-4000-b860-0000000000e1', 'bad token; drop')$$,
                 'PGRST', null, 'invalid token refused');
select throws_ok($$select api.register_push_token('00000000-0000-4000-b860-0000000000e3', 'ExponentPushToken[x]')$$,
                 'PGRST', null, 'other user''s device refused');
select throws_ok($$select api.register_push_token('00000000-0000-4000-b860-00000000ffff', 'ExponentPushToken[x]')$$,
                 'PGRST', null, 'unknown device refused');
-- the same token re-registered from the second device (reinstall) leaves the first one
select lives_ok($$select api.register_push_token('00000000-0000-4000-b860-0000000000e2', 'ExponentPushToken[abc-123]')$$,
                'token moves to the second device');
reset role;
select is((select push_token from core.devices where id = '00000000-0000-4000-b860-0000000000e1'), null,
          'first device lost the moved token');
select is((select count(*)::int from core.devices where push_token = 'ExponentPushToken[abc-123]'), 1, 'a token on one device only');
set local role authenticated;
select is(api.register_push_token('00000000-0000-4000-b860-0000000000e1', 'ExponentPushToken[def]', false) ->> 'push_enabled',
          'false', 'permission off: token kept, push off');
reset role;

-- 40-70 alert → confirm queued; answered "me" → cancel queued (design N §4)
insert into core.alerts (id, user_id, kind, transaction_id, score, band, status, reasons, bank_id) values
 ('00000000-0000-4000-b860-0000000000d1', '00000000-0000-4000-b860-00000000000a', 'anomaly',
  '00000000-0000-4000-b860-0000000000f1', 55, 'ask', 'awaiting_user', '[{"code":"NEW_PAYEE","params":{},"weight":25}]', 'banque_baobab'),
 ('00000000-0000-4000-b860-0000000000d2', '00000000-0000-4000-b860-00000000000a', 'fraud',
  '00000000-0000-4000-b860-0000000000f1', 88, 'bank', 'escalated', '[{"code":"R1","params":{},"weight":72}]', 'banque_baobab');
select is((select type from ops.push_log where alert_id = '00000000-0000-4000-b860-0000000000d1' order by id limit 1),
          'confirm', 'insert 40-70 → confirm queued');
select is((select jsonb_array_length(api.notify_get(id) -> 'tokens') from ops.push_log
            where alert_id = '00000000-0000-4000-b860-0000000000d1' order by id limit 1), 1,
          'notify_get: only the enabled device token');
set local role authenticated;
select lives_ok($$select api.answer_alert('00000000-0000-4000-b860-0000000000c1', '00000000-0000-4000-b860-0000000000d1', 'me',
                                         '00000000-0000-4000-b860-0000000000e2')$$, 'answered "me"');
reset role;
select is((select payload from ops.push_log where alert_id = '00000000-0000-4000-b860-0000000000d1' and type = 'cancel'),
          (select jsonb_build_object('type', 'cancel', 'channel', 'security', 'alert_id', '00000000-0000-4000-b860-0000000000d1'::uuid,
                                     'silent', true, 'sent_at', payload -> 'sent_at')
             from ops.push_log where alert_id = '00000000-0000-4000-b860-0000000000d1' and type = 'cancel'),
          'cancel payload: type, alert id, nothing personal');
select is((select count(*)::int from ops.push_log where alert_id = '00000000-0000-4000-b860-0000000000d2' and type = 'cancel'), 0,
          'bank band: no cancel');
update core.alerts set status = 'decided_legit' where id = '00000000-0000-4000-b860-0000000000d2';
select is((select type from ops.push_log where alert_id = '00000000-0000-4000-b860-0000000000d2' order by id desc limit 1),
          'legit', 'bank decision → legit (replaces "alerted" by alert id)');

select is(api.notify_drop_tokens(array['ExponentPushToken[abc-123]']), 1, 'dead token dropped');
select ok((ops.push_latency(now() - interval '1 minute')) ? 'p95_ms', 'push_latency reports p95');

select * from finish();
rollback;
