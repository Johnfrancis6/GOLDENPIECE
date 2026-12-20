-- B8.3: api.upsert_real_estate + api.add_valuation + apply_mutations routes (P4) and the upsert_debt route (P5):
-- create with its first valuation, replay, edit (row_version, conflict, currency fixed), new valuation shown by
-- get_portfolio, invalid input, other user's property, recompute enqueued.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;
grant usage on schema extensions to anon, authenticated;
select plan(20);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at) values
 ('00000000-0000-4000-b830-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b83a@test.invalid', '{}', false, now(), now()),
 ('00000000-0000-4000-b830-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b83b@test.invalid', '{}', false, now(), now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b830-00000000000a","role":"authenticated"}';

create temp table r1 on commit drop as
  select api.upsert_real_estate('00000000-0000-4000-b830-0000000000c1', '00000000-0000-4000-b830-0000000000e1',
                                ' Appartement Cocody ', 'ci', 'XOF', 45000000, current_date - 200) as x;
select is((select x ->> 'status' from r1), 'applied', 'property created');
select is((select (x ->> 'row_version')::int from r1), 1, 'row_version 1');
select is((select name || '/' || country from core.real_estate where id = '00000000-0000-4000-b830-0000000000e1'),
          'Appartement Cocody/CI', 'name trimmed, country upper-cased');
select is((select count(*) from core.real_estate_valuations where real_estate_id = '00000000-0000-4000-b830-0000000000e1')::int, 1,
          'first valuation stored with the property');
select is(api.upsert_real_estate('00000000-0000-4000-b830-0000000000c1', '00000000-0000-4000-b830-0000000000e1',
                                 'Autre', 'SN', 'XOF', 1, current_date) ->> 'status', 'applied', 'replay returns the stored result');
select is((select count(*) from core.real_estate where user_id = '00000000-0000-4000-b830-00000000000a')::int, 1, 'replay inserts nothing');
select is((api.get_portfolio() #>> '{data,real_estate,0,stale}')::boolean, true, '200-day-old valuation is stale (> 6 months)');

-- "Nouvelle estimation"
select is(api.add_valuation('00000000-0000-4000-b830-0000000000c2', '00000000-0000-4000-b830-0000000000e1', 48000000, current_date)
          ->> 'status', 'applied', 'new valuation applied');
select is((api.get_portfolio() #>> '{data,real_estate,0,value,m}')::bigint, 48000000::bigint, 'get_portfolio shows the newest value');
select is((api.get_portfolio() #>> '{data,real_estate,0,stale}')::boolean, false, 'no longer stale');

-- edit: name, country; base_version conflict; currency fixed
select is(api.upsert_real_estate('00000000-0000-4000-b830-0000000000c3', '00000000-0000-4000-b830-0000000000e1',
                                 'Appartement Riviera', 'CI', 'XOF', null, null, 1) ->> 'row_version', '2', 'edit bumps row_version');
select is(api.upsert_real_estate('00000000-0000-4000-b830-0000000000c4', '00000000-0000-4000-b830-0000000000e1',
                                 'Vieux nom', 'CI', 'XOF', null, null, 1) ->> 'status', 'conflict', 'stale base_version → conflict');
select is(api.upsert_real_estate('00000000-0000-4000-b830-0000000000c5', '00000000-0000-4000-b830-0000000000e1',
                                 'Appartement Riviera', 'CI', 'EUR') ->> 'reason_key', 'real_estate.currency', 'currency change refused');
select is(api.upsert_real_estate('00000000-0000-4000-b830-0000000000c6', '00000000-0000-4000-b830-0000000000e2',
                                 'Terrain', 'SN', 'XOF') ->> 'reason_key', 'real_estate.value_required', 'new property needs a value');

select throws_ok($$select api.upsert_real_estate('00000000-0000-4000-b830-0000000000c7', '00000000-0000-4000-b830-0000000000e3', 'X', 'ZZ', 'XOF', 1, current_date)$$,
                 'PGRST', null, 'unknown country');
select throws_ok($$select api.add_valuation('00000000-0000-4000-b830-0000000000c8', '00000000-0000-4000-b830-0000000000e1', 1, current_date + 30)$$,
                 'PGRST', null, 'future valuation date');

-- outbox routes: property + valuation + debt in one batch
create temp table m on commit drop as select api.apply_mutations(jsonb_build_array(
  jsonb_build_object('client_id', '00000000-0000-4000-b830-0000000000d1', 'rpc', 'upsert_real_estate', 'args', jsonb_build_object(
    'id', '00000000-0000-4000-b830-0000000000e4', 'name', 'Terrain Bingerville', 'country', 'CI', 'currency', 'XOF',
    'value_minor', 12000000, 'valued_on', current_date - 3)),
  jsonb_build_object('client_id', '00000000-0000-4000-b830-0000000000d2', 'rpc', 'add_valuation', 'args', jsonb_build_object(
    'real_estate_id', '00000000-0000-4000-b830-0000000000e4', 'value_minor', 12500000, 'valued_on', current_date)),
  jsonb_build_object('client_id', '00000000-0000-4000-b830-0000000000d3', 'rpc', 'upsert_debt', 'args', jsonb_build_object(
    'id', '00000000-0000-4000-b830-0000000000f1', 'name', 'Prêt immobilier', 'lender', 'Banque Lagune', 'currency', 'XOF',
    'principal_minor', 25000000, 'balance_minor', 18400000, 'annual_rate_bp', 650, 'monthly_payment_minor', 85000))
)) -> 'results' as x;
select is((select string_agg(e ->> 'status', ',') from m, jsonb_array_elements(x) e), 'applied,applied,applied', 'routes: all three applied');
select is((api.get_portfolio() #>> '{data,totals,debts_ref}')::bigint, 18400000::bigint, 'debt in totals');
reset role;
select ok(exists (select 1 from ops.recompute_queue where user_id = '00000000-0000-4000-b830-00000000000a'), 'recompute enqueued');

-- user B cannot value A's property
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b830-00000000000b","role":"authenticated"}';
select throws_ok($$select api.add_valuation('00000000-0000-4000-b830-0000000000c9', '00000000-0000-4000-b830-0000000000e1', 1, current_date)$$,
                 'PGRST', null, 'other user''s property: not found');

select * from finish();
rollback;
