-- B7.5: budgets — get_budgets, upsert_budget / delete_budget (+ apply_mutations routes),
-- 80 / 100 % alerts once per budget and month, re-arm on edit, get_home budget, push payload.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;
grant usage on schema extensions to anon, authenticated;
select plan(36);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at) values
 ('00000000-0000-4000-b750-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b75a@test.invalid', '{}', false, now(), now()),
 ('00000000-0000-4000-b750-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b75b@test.invalid', '{}', false, now(), now());
update core.profiles set timezone = 'Africa/Dakar', ref_currency = 'XOF'
 where user_id in ('00000000-0000-4000-b750-00000000000a', '00000000-0000-4000-b750-00000000000b');
insert into core.accounts (id, user_id, kind, display_name, currency, balance_minor) values
 ('00000000-0000-4000-b750-0000000000a1', '00000000-0000-4000-b750-00000000000a', 'bank', 'Compte A', 'XOF', 100000);

-- one operation now (current month in Dakar = UTC), category c, amount x
create function pg_temp.op(n int, cat text, amt bigint, dir text default 'DBIT', ts timestamptz default now() - interval '1 second')
returns void language sql as $$
  insert into core.transactions (id, user_id, account_id, provider_entry_id, status, cdt_dbt_ind, amount_minor, currency,
                                 booking_ts, value_date, cp_key, cp_name, category_id, category_source)
  values (('00000000-0000-4000-b750-1000000000' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-4000-b750-00000000000a',
          '00000000-0000-4000-b750-0000000000a1', 'e' || n, 'BOOK', dir, amt, 'XOF', ts, ts::date, 'n:x', 'X', cat, 'keyword')
$$;
create function pg_temp.mut(cid text, rpc text, args jsonb) returns jsonb language sql as $$
  select api.apply_mutations(jsonb_build_array(jsonb_build_object('client_id', cid, 'rpc', rpc, 'args', args)))->'results'->0
$$;
create function pg_temp.items(m text default null) returns jsonb language sql as $$
  select api.get_budgets(m)->'data'->'items'
$$;
create function pg_temp.nalerts() returns int language sql as $$
  select count(*)::int from core.alerts where user_id = '00000000-0000-4000-b750-00000000000a' and kind = 'budget'
$$;
grant execute on all functions in schema pg_temp to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b750-00000000000a","role":"authenticated"}';

-- ── empty ─────────────────────────────────────────────────────────────────
select is(pg_temp.items(), '[]'::jsonb, 'no budget: empty items');
select is(api.get_home()->'data'->'budget', 'null'::jsonb, 'home: budget null without budget');

-- ── create / validation ───────────────────────────────────────────────────
select is(pg_temp.mut('00000000-0000-7000-b750-000000000001', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a1","category_id":"groceries","amount":100000}')->>'status', 'applied', 'create groceries 100 000');
select is(pg_temp.mut('00000000-0000-7000-b750-000000000001', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a1","category_id":"groceries","amount":100000}')->>'status', 'duplicate', 'replay: duplicate');
select is(pg_temp.mut('00000000-0000-7000-b750-000000000002', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a2","category_id":"income","amount":1000}')->>'reason_key', 'budget.category', 'income refused');
select is(pg_temp.mut('00000000-0000-7000-b750-000000000003', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a2","category_id":"housing.rent","amount":1000}')->>'reason_key', 'budget.category', 'sub-category refused');
select is(pg_temp.mut('00000000-0000-7000-b750-000000000004', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a2","category_id":"housing","amount":0}')->>'reason_key', 'budget.amount', 'amount 0 refused');
select is(pg_temp.mut('00000000-0000-7000-b750-000000000005', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a3","category_id":"groceries","amount":5000}')->>'reason_key', 'budget.exists', 'second recurring budget on the same category refused');
select is(pg_temp.mut('00000000-0000-7000-b750-000000000006', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a4","category_id":"housing","amount":200000}')->>'status', 'applied', 'create housing 200 000');
select is((select jsonb_agg(x->>'state') from jsonb_array_elements(pg_temp.items()) x), '["ok", "ok"]'::jsonb, 'two budgets at 0 %');

-- ── spent from S5 definitions, thresholds ─────────────────────────────────
reset role;
select pg_temp.op(1, 'groceries', 50000);
select pg_temp.op(2, 'housing.rent', 150000);
select pg_temp.op(3, 'groceries', 99999, 'DBIT', now() - interval '3 months');
set local role authenticated;
select is((select x->>'pct' from jsonb_array_elements(pg_temp.items()) x where x->>'category_id' = 'groceries'), '50', 'groceries 50 % (older month ignored)');
select is((select x->>'spent' from jsonb_array_elements(pg_temp.items()) x where x->>'category_id' = 'housing'), '150000', 'sub-category counted in its root');
select is((select jsonb_agg(x->>'category_id') from jsonb_array_elements(pg_temp.items()) x), '["housing", "groceries"]'::jsonb, 'highest percentage first');
select is(pg_temp.nalerts(), 0, 'no alert under 80 %');
reset role;
select pg_temp.op(4, 'groceries', 35000);
set local role authenticated;
select is(pg_temp.nalerts(), 1, '85 %: one alert');
select is((select reasons->0->>'code' from core.alerts where kind = 'budget' and status = 'open'), 'budget80', 'it is budget80');
reset role;
select pg_temp.op(5, 'groceries', 1000);
set local role authenticated;
select is(pg_temp.nalerts(), 1, '86 %: no second 80 % alert');
reset role;
select pg_temp.op(6, 'groceries', 20000);
set local role authenticated;
select is(pg_temp.nalerts(), 2, '106 %: 100 % alert');
select is((select reasons->0->>'code' from core.alerts where kind = 'budget' and status = 'open'), 'budget100', 'only the 100 % alert stays open');
select is((select x->>'state' from jsonb_array_elements(pg_temp.items()) x where x->>'category_id' = 'groceries'), '100', 'state 100');
select is((select x->>'left' from jsonb_array_elements(pg_temp.items()) x where x->>'category_id' = 'groceries'), '-6000', 'left negative when over');
select is((select jsonb_agg(x->>'category_id') from jsonb_array_elements(pg_temp.items()) x), '["groceries", "housing"]'::jsonb, 'over budget first');
select is(api.get_home()->'data'->'budget'->'worst'->>'category_id', 'groceries', 'home: worst = groceries');
select is(api.get_home()->'data'->'budget'->>'budgeted', '300000', 'home: budgeted = sum');
select is(api.get_budgets()->'data'->>'left', '44000', 'total left (300 000 − 256 000)');

-- ── re-arm on edit, conflict, override, delete ────────────────────────────
select is(pg_temp.mut('00000000-0000-7000-b750-000000000007', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a1","category_id":"groceries","amount":200000,"base_version":1}')->>'status', 'applied', 'edit to 200 000');
select is((select count(*)::int from core.alerts where kind = 'budget' and status = 'open'), 0, 'edit below 80 %: open alerts closed');
select is((select array[notified_80, notified_100]::text from core.budgets where id = '00000000-0000-4000-b750-2000000000a1'), '{NULL,NULL}', 're-armed');
select is(pg_temp.mut('00000000-0000-7000-b750-000000000008', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a1","category_id":"groceries","amount":50000,"base_version":1}')->>'status', 'conflict', 'stale base_version: conflict');
select is(pg_temp.mut('00000000-0000-7000-b750-000000000009', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a5","category_id":"groceries","amount":300000,"month":"2026-09"}')->>'status', 'applied', 'override for September');
select is((select x->>'amount' from jsonb_array_elements(pg_temp.items('2026-09')) x where x->>'category_id' = 'groceries'), '300000', 'September uses its override');
select is((select x->>'amount' from jsonb_array_elements(pg_temp.items()) x where x->>'category_id' = 'groceries'), '200000', 'current month keeps the recurring amount');
select is(pg_temp.mut('00000000-0000-7000-b750-00000000000a', 'delete_budget', '{"id":"00000000-0000-4000-b750-2000000000a4"}')->>'status', 'applied', 'delete housing');
select is((select jsonb_agg(x->>'category_id') from jsonb_array_elements(pg_temp.items()) x), '["groceries"]'::jsonb, 'housing gone');

-- ── other user, push payload ──────────────────────────────────────────────
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b750-00000000000b","role":"authenticated"}';
select is(pg_temp.mut('00000000-0000-7000-b750-00000000000b', 'upsert_budget',
  '{"id":"00000000-0000-4000-b750-2000000000a1","category_id":"groceries","amount":1}')->>'reason_key', 'budget.not_found', 'other user cannot edit');
reset role;
select is((select (payload->'args') - 'operator' from ops.push_log where user_id = '00000000-0000-4000-b750-00000000000a' and type = 'budget80'),
          jsonb_build_object('category', 'groceries', 'pct', 85, 'month', to_char(now() at time zone 'Africa/Dakar', 'YYYY-MM'),
            'last_day', to_char((date_trunc('month', now() at time zone 'Africa/Dakar') + interval '1 month - 1 day')::date, 'YYYY-MM-DD')),
          'push args: category, pct, month, last day; no amount while hidden');

select * from finish();
rollback;
