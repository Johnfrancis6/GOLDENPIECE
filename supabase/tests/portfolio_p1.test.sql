-- B8.1: get_portfolio for P1 Portefeuille — change_month (flows removed, real estate added inside the
-- window left out), series_as_of, real estate stale after 6 months, debts with lender, totals, allocation.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;
grant usage on schema extensions to anon, authenticated;
select plan(14);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at) values
 ('00000000-0000-4000-b810-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b81a@test.invalid', '{}', false, now(), now()),
 ('00000000-0000-4000-b810-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b81b@test.invalid', '{}', false, now(), now());
update core.profiles set timezone = 'Africa/Dakar', ref_currency = 'XOF', language = 'fr'
 where user_id in ('00000000-0000-4000-b810-00000000000a', '00000000-0000-4000-b810-00000000000b');

insert into core.real_estate (id, user_id, name, country, currency) values
 ('00000000-0000-4000-b810-0000000000e1', '00000000-0000-4000-b810-00000000000a', 'Appartement Cocody', 'CI', 'XOF'),
 ('00000000-0000-4000-b810-0000000000e2', '00000000-0000-4000-b810-00000000000a', 'Terrain Bingerville', 'CI', 'XOF');
insert into core.real_estate_valuations (id, real_estate_id, value_minor, valued_on) values
 (gen_random_uuid(), '00000000-0000-4000-b810-0000000000e1', 45000000, current_date - 60),
 (gen_random_uuid(), '00000000-0000-4000-b810-0000000000e2', 12000000, current_date - interval '7 months');
insert into core.debts (id, user_id, name, lender, currency, principal_minor, balance_minor, annual_rate_bp, monthly_payment_minor) values
 ('00000000-0000-4000-b810-0000000000d1', '00000000-0000-4000-b810-00000000000a', 'Prêt immobilier', 'Banque Lagune', 'XOF', 20000000, 18400000, 650, 85000);

-- batch series: d0 = today − 31, d1 = today − 1; X bought for 300 inside the window; RE:new appears inside it
insert into analytics.portfolio_daily (user_id, d, instrument_id, qty, price_local, value_local_minor, value_ref_minor, flow_ref_minor, flow_local_minor) values
 ('00000000-0000-4000-b810-00000000000a', current_date - 31, 'X', 1, 1000, 1000, 1000, 0, 0),
 ('00000000-0000-4000-b810-00000000000a', current_date - 31, 'RE:old', 1, null, 5000, 5000, 0, 0),
 ('00000000-0000-4000-b810-00000000000a', current_date - 31, 'CASH:XOF', 1, null, 999, 999, 0, 0),
 ('00000000-0000-4000-b810-00000000000a', current_date - 10, 'X', 2, 650, 1300, 1300, 300, 300),
 ('00000000-0000-4000-b810-00000000000a', current_date - 1, 'X', 2, 750, 1500, 1500, 0, 0),
 ('00000000-0000-4000-b810-00000000000a', current_date - 1, 'RE:old', 1, null, 5500, 5500, 0, 0),
 ('00000000-0000-4000-b810-00000000000a', current_date - 1, 'RE:new', 1, null, 2000, 2000, 0, 0),
 ('00000000-0000-4000-b810-00000000000a', current_date - 1, 'CASH:XOF', 1, null, 5, 5, 0, 0);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b810-00000000000a","role":"authenticated"}';
create temp table r on commit drop as select api.get_portfolio() -> 'data' as d;

select is((select d -> 'change_month' ->> 'abs' from r)::bigint, 700::bigint, 'change: 7000 − 6000 − 300 bought (RE added in the window and cash left out)');
select is((select d -> 'change_month' ->> 'pct' from r)::numeric, 11.67, 'change pct on the start value');
select is((select d -> 'change_month' ->> 'from' from r)::date, current_date - 31, 'change from = latest day ≥ 30 days back');
select is((select d ->> 'series_as_of' from r)::date, current_date - 1, 'series_as_of = last batch day');
select is((select (e ->> 'stale')::boolean from r, jsonb_array_elements(d -> 'real_estate') e where e ->> 'name' = 'Terrain Bingerville'), true, 'valued 7 months ago: stale');
select is((select (e ->> 'stale')::boolean from r, jsonb_array_elements(d -> 'real_estate') e where e ->> 'name' = 'Appartement Cocody'), false, 'valued 2 months ago: not stale');
select is((select d -> 'debts' -> 0 ->> 'lender' from r), 'Banque Lagune', 'debt carries its lender (#7)');
select is((select (d -> 'debts' -> 0 ->> 'rate_bp')::int from r), 650, 'debt rate');
select is((select (d -> 'debts' -> 0 -> 'monthly_payment' ->> 'm')::bigint from r), 85000::bigint, 'debt monthly payment');
select is((select (d -> 'totals' ->> 'real_estate_ref')::bigint from r), 57000000::bigint, 'real-estate subtotal');
select is((select (d -> 'totals' ->> 'debts_ref')::bigint from r), 18400000::bigint, 'debts subtotal');
select is((select d -> 'allocation' -> 'class' -> 0 ->> 'key' from r), 'real_estate', 'allocation by class: real estate only');
select is((select (d -> 'allocation' -> 'class' -> 0 ->> 'share')::numeric from r), 1.0000, 'one key: share 1');

-- a user without batch history: no change line
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b810-00000000000b","role":"authenticated"}';
select is(api.get_portfolio() -> 'data' -> 'change_month', 'null'::jsonb, 'no series: change_month null');

select * from finish();
rollback;
