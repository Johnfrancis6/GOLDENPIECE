-- B8.5: alerts centre — api.get_alert extras (tx.account, bank, answered device) and the
-- apply_mutations route for B13 answers queued offline (answer_alert): applied, replay, already
-- answered from another device, unknown alert, other user's alert. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;
grant usage on schema extensions to anon, authenticated;
select plan(16);
alter table core.transactions alter column value_date set default current_date;   -- fixtures only (rolled back)

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at) values
 ('00000000-0000-4000-b850-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b85a@test.invalid', '{}', false, now(), now()),
 ('00000000-0000-4000-b850-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b85b@test.invalid', '{}', false, now(), now());
insert into core.accounts (id, user_id, kind, provider_account_id, display_name, institution, currency, balance_minor, balance_at)
values ('00000000-0000-4000-b850-0000000000a1', '00000000-0000-4000-b850-00000000000a', 'bank', 'x', 'Compte courant',
        'banque_baobab', 'XOF', 500000, now());
insert into core.transactions (id, user_id, account_id, provider_entry_id, status, cdt_dbt_ind, amount_minor, currency,
                               booking_ts, cp_name, cp_key, category_id, category_source)
values ('00000000-0000-4000-b850-0000000000f1', '00000000-0000-4000-b850-00000000000a', '00000000-0000-4000-b850-0000000000a1',
        'b85-1', 'BOOK', 'DBIT', 180000, 'XOF', now() - interval '1 hour', 'Awa Koné', 'n:awa kone', 'transfers.family', 'keyword');
insert into core.alerts (id, user_id, kind, transaction_id, score, band, status, reasons, bank_id) values
 ('00000000-0000-4000-b850-0000000000d1', '00000000-0000-4000-b850-00000000000a', 'anomaly',
  '00000000-0000-4000-b850-0000000000f1', 55, 'ask', 'awaiting_user',
  '[{"code":"NEW_PAYEE","params":{},"weight":25}]', 'banque_baobab'),
 ('00000000-0000-4000-b850-0000000000d2', '00000000-0000-4000-b850-00000000000a', 'fraud',
  '00000000-0000-4000-b850-0000000000f1', 88, 'bank', 'escalated', '[{"code":"R1","params":{},"weight":72}]', 'banque_baobab');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b850-00000000000a","role":"authenticated"}';
create temp table g on commit drop as select api.get_alert('00000000-0000-4000-b850-0000000000d1') x;
select is((select x #>> '{tx,account,display_name}' from g), 'Compte courant', 'get_alert: tx.account (B13 "Compte")');
select is((select (x #>> '{tx,amount,m}')::bigint from g), 180000::bigint, 'get_alert: tx amount');
select is((select x #>> '{bank,name}' from g), 'Banque Baobab', 'get_alert: bank name (B14)');
select ok((select (x -> 'bank') ? 'phone' from g), 'get_alert: bank.phone key (null for fictitious banks)');
select ok((select x -> 'answered' = 'null'::jsonb or x -> 'answered' is null from g), 'not answered yet');
select is(jsonb_array_length(api.list_alerts('open') -> 'items'), 2, 'two open alerts');

-- B13 answer queued offline, replayed through apply_mutations
create temp table m on commit drop as select api.apply_mutations(jsonb_build_array(jsonb_build_object(
  'client_id', '00000000-0000-4000-b850-0000000000c1', 'rpc', 'answer_alert',
  'args', jsonb_build_object('alert_id', '00000000-0000-4000-b850-0000000000d1', 'answer', 'me',
                             'device_id', '00000000-0000-4000-b850-0000000000e1')))) x;
select is((select x #>> '{results,0,status}' from m), 'applied', 'answer_alert routed: applied');
select is((select x #>> '{results,0,result,status}' from m), 'confirmed_by_user', '"me" on 40-70 → confirmed_by_user');
select is(api.apply_mutations(jsonb_build_array(jsonb_build_object(
  'client_id', '00000000-0000-4000-b850-0000000000c1', 'rpc', 'answer_alert',
  'args', jsonb_build_object('alert_id', '00000000-0000-4000-b850-0000000000d1', 'answer', 'me')))) #>> '{results,0,status}',
  'duplicate', 'replay → duplicate');
select is(api.get_alert('00000000-0000-4000-b850-0000000000d1') #>> '{answered,device_id}',
          '00000000-0000-4000-b850-0000000000e1', 'get_alert: answering device (B13 "autre appareil")');
select is(api.get_alert('00000000-0000-4000-b850-0000000000d1') #>> '{answered,answer}', 'me', 'get_alert: answer');
select is(jsonb_array_length(api.list_alerts('open') -> 'items'), 1, 'answered alert leaves the open list');
select is(api.apply_mutations(jsonb_build_array(jsonb_build_object(
  'client_id', '00000000-0000-4000-b850-0000000000c2', 'rpc', 'answer_alert',
  'args', jsonb_build_object('alert_id', '00000000-0000-4000-b850-0000000000d1', 'answer', 'not_me')))) #>> '{results,0,result,already_answered}',
  'true', 'second answer (other device) → already answered');
select is(api.apply_mutations(jsonb_build_array(jsonb_build_object(
  'client_id', '00000000-0000-4000-b850-0000000000c3', 'rpc', 'answer_alert',
  'args', jsonb_build_object('alert_id', '00000000-0000-4000-b850-00000000ffff', 'answer', 'me')))) #>> '{results,0,reason_key}',
  'alert.not_found', 'unknown alert → rejected alert.not_found');
-- bank band: answer recorded, status kept (escalated)
select is(api.answer_alert('00000000-0000-4000-b850-0000000000c4', '00000000-0000-4000-b850-0000000000d2', 'not_me') ->> 'status',
          'escalated', 'bank band keeps its status');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-b850-00000000000b","role":"authenticated"}';
select throws_ok($$select api.get_alert('00000000-0000-4000-b850-0000000000d2')$$, 'PGRST', null, 'other user: not found');

select * from finish();
rollback;
