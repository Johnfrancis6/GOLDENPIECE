-- B7.4: categories, rules, set_category, get_transaction, get_spending / get_flows
-- (numbers must equal app/src/lib/spending.ts on the same rows).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;
grant usage on schema extensions to anon, authenticated;
select plan(39);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at) values
 ('00000000-0000-4000-b740-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b74a@test.invalid', '{}', false, now(), now()),
 ('00000000-0000-4000-b740-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b74b@test.invalid', '{}', false, now(), now());
update core.profiles set timezone = 'Africa/Dakar', ref_currency = 'XOF'
 where user_id in ('00000000-0000-4000-b740-00000000000a', '00000000-0000-4000-b740-00000000000b');
insert into core.accounts (id, user_id, kind, display_name, currency, balance_minor) values
 ('00000000-0000-4000-b740-0000000000a1', '00000000-0000-4000-b740-00000000000a', 'bank', 'Compte A', 'XOF', 100000),
 ('00000000-0000-4000-b740-0000000000b1', '00000000-0000-4000-b740-00000000000b', 'bank', 'Compte B', 'XOF', 100000);

-- September 2026 (closed month) and August 2026
insert into core.transactions (id, user_id, account_id, provider_entry_id, status, cdt_dbt_ind, amount_minor, currency,
                               booking_ts, value_date, cp_key, cp_name, remittance_info, category_id, category_source)
select ('00000000-0000-4000-b740-1000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-4000-b740-00000000000a', '00000000-0000-4000-b740-0000000000a1', 'e' || n, st, dir, amt, 'XOF',
       ts::timestamptz, ts::date, 'n:' || coalesce(cp, 'x'), cp, rem, cat, case when cat is null then 'none' else 'keyword' end
from (values
  (1, 'BOOK', 'CRDT', 500000, '2026-09-01 08:00Z', 'EMPLOYEUR SA', 'Salaire', 'income.salary'),
  (2, 'BOOK', 'CRDT', 100000, '2026-09-05 08:00Z', 'Client', 'Vente', 'income.business'),
  (3, 'BOOK', 'CRDT', 20000, '2026-09-06 08:00Z', 'Inconnu', null, null),
  (4, 'BOOK', 'DBIT', 150000, '2026-09-02 08:00Z', 'Bailleur', 'Loyer', 'housing.rent'),
  (5, 'BOOK', 'DBIT', 80000, '2026-09-10 08:00Z', 'Boutique Ndiaye', 'Achat', 'groceries'),
  (6, 'BOOK', 'DBIT', 30000, '2026-09-11 08:00Z', 'Taxi', null, 'transport'),
  (7, 'BOOK', 'DBIT', 50000, '2026-09-12 08:00Z', 'Epargne', null, 'savings'),
  (8, 'BOOK', 'DBIT', 10000, '2026-09-13 08:00Z', 'Moi', null, 'transfers.internal'),
  (9, 'BOOK', 'DBIT', 5000, '2026-09-14 08:00Z', 'Boutique  NDIAYÉ', null, null),
  (10, 'BOOK', 'DBIT', 7000, '2026-09-15 08:00Z', 'Divers', null, 'other'),
  (11, 'RJCT', 'DBIT', 99999, '2026-09-16 08:00Z', 'Boutique Ndiaye', null, 'groceries'),
  (12, 'BOOK', 'DBIT', 60000, '2026-08-10 08:00Z', 'Marché', null, 'groceries'),
  (13, 'BOOK', 'DBIT', 150000, '2026-08-02 08:00Z', 'Bailleur', 'Loyer', 'housing.rent'),
  (14, 'BOOK', 'DBIT', 1000, '2026-09-30 23:59:59Z', 'Boutique Ndiaye', null, 'leisure'),
  (15, 'BOOK', 'DBIT', 1000, '2026-10-01 00:00Z', 'Hors mois', null, 'leisure')
) v(n, st, dir, amt, ts, cp, rem, cat);
insert into core.transactions (id, user_id, account_id, provider_entry_id, status, cdt_dbt_ind, amount_minor, currency,
                               booking_ts, value_date, cp_key, cp_name, category_source)
values ('00000000-0000-4000-b740-2000000000b1', '00000000-0000-4000-b740-00000000000b', '00000000-0000-4000-b740-0000000000b1',
        'b1', 'BOOK', 'DBIT', 5, 'XOF', '2026-09-10 08:00Z', '2026-09-10', 'n:x', 'Autre', 'none');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b740-00000000000a","role":"authenticated"}';

-- ── get_spending (Sept: 14 rows in the month, 1 rejected excluded) ─────────
select is(api.get_spending('2026-09')->'data'->>'spent', '273000', 'spent: out, savings and own transfers excluded, uncategorised in');
select is(api.get_spending('2026-09')->'data'->>'income', '600000', 'income: income family credits only');
select is(api.get_spending('2026-09')->'data'->>'fixed', '150000', 'fixed charges');
select is(api.get_spending('2026-09')->'data'->>'ops', '11', 'rows of the month, rejected ignored, month edge in zone');
select is(api.get_spending('2026-09')->'data'->>'uncategorised_count', '1', 'uncategorised spending rows');
select is(api.get_spending('2026-09')->'data'->>'prev_spent', '210000', 'previous month spending');
select is(api.get_spending('2026-09')->'data'->>'closed', 'true', 'September is closed');
select is((select jsonb_agg(x->>'category_id') from jsonb_array_elements(api.get_spending('2026-09')->'data'->'by_category') x),
          '["housing", "groceries", "transport", "other", "leisure"]'::jsonb, 'by_category: roots, spent desc');
select is((select x->>'change_pct' from jsonb_array_elements(api.get_spending('2026-09')->'data'->'by_category') x
           where x->>'category_id' = 'groceries')::numeric, 33.3333, 'change vs previous month');
select is((select x->'change_pct' from jsonb_array_elements(api.get_spending('2026-09')->'data'->'by_category') x
           where x->>'category_id' = 'transport'), 'null'::jsonb, 'no change when previous month had 0');
select is((api.get_spending('2026-09')->'data'->'indicators'->>'savings_rate')::numeric, 54.5000, 'savings rate');
select is((api.get_spending('2026-09')->'data'->'indicators'->>'reste_a_vivre')::bigint, 450000::bigint, 'reste à vivre');
select is((api.get_spending('2026-09')->'data'->'indicators'->>'fixed_share')::numeric, 25.0000, 'fixed share');
select is((api.get_spending('2026-09')->'data'->'indicators'->>'mom_change')::numeric, 30.0000, 'closed month: whole months');
select is(api.get_spending('2026-08')->'data'->'indicators'->'savings_rate', 'null'::jsonb, 'no income → null indicators');
select is(api.get_spending('2026-09', api.get_spending('2026-09')->>'etag')->>'not_modified', 'true', 'etag');
select throws_ok($$select api.get_spending('2026-13')$$, 'PGRST', null, 'bad month rejected');

-- ── get_flows ─────────────────────────────────────────────────────────────
select is((select jsonb_object_agg(x->>'target', (x->>'value')::bigint) from jsonb_array_elements(api.get_flows('2026-09')->'data'->'links') x
           where x->>'source' = 'hub'),
          '{"housing": 150000, "groceries": 80000, "transport": 30000, "leisure": 1000, "__others": 12000, "__savings": 327000}'::jsonb,
          'uses: top categories (other excluded) + Autres + Épargne');
select is((select count(*)::int from jsonb_array_elements(api.get_flows('2026-09')->'data'->'links') x where x->>'target' = 'hub'), 2,
          'sources: the two income sub-categories');

-- ── categories ────────────────────────────────────────────────────────────
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000001","rpc":"upsert_category",
  "args":{"id":"00000000-0000-4000-b740-c00000000001","parent_id":null,"name":" Tontine ","badge":"Épargne","hidden":false}}]')
  ->'results'->0->>'status', 'applied', 'top-level user category (bare uuid)');
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000002","rpc":"upsert_category",
  "args":{"id":"u:00000000-0000-4000-b740-c00000000002","parent_id":"u:00000000-0000-4000-b740-c00000000001","name":"Mensuelle","badge":null,"hidden":false}}]')
  ->'results'->0->>'status', 'applied', 'sub-category of a user category');
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000003","rpc":"upsert_category",
  "args":{"id":"00000000-0000-4000-b740-c00000000003","parent_id":"u:00000000-0000-4000-b740-c00000000002","name":"Trop","hidden":false}}]')
  ->'results'->0->>'status', 'rejected', 'no third level');
select is((select x->>'name' from jsonb_array_elements(api.get_categories()->'data'->'tree') x
           where x->>'id' = 'u:00000000-0000-4000-b740-c00000000001'), 'Tontine', 'get_categories: user category, trimmed');
select is((select count(*)::int from jsonb_array_elements(api.get_categories()->'data'->'tree') x where x->>'id' = 'groceries'), 1,
          'get_categories: default tree included');
reset role;
select is(core.cat_root('00000000-0000-4000-b740-00000000000a', 'u:00000000-0000-4000-b740-c00000000002'),
          'u:00000000-0000-4000-b740-c00000000001', 'root of a user sub-category');
set local role authenticated;

-- ── set_category + similar + rule ─────────────────────────────────────────
select is(api.get_transaction('00000000-0000-4000-b740-100000000005')->>'similar_count', '2', 'similar: same payee folded (not the rejected row)');
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000010","rpc":"set_category",
  "args":{"tx_id":"00000000-0000-4000-b740-100000000005","category_id":"00000000-0000-4000-b740-c00000000002","base_version":1,
          "apply_to_similar":true,"similar_ids":["00000000-0000-4000-b740-100000000009","00000000-0000-4000-b740-100000000014","00000000-0000-4000-b740-100000000006"],
          "create_rule":true,"rule":{"id":"00000000-0000-7000-b740-0000000000r1","field":"remittance","type":"contains","pattern":"BOUTIQUE NDIAYE"}}}]')
  ->'results'->0->>'status', 'rejected', 'bad rule id rejected as a whole');
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000011","rpc":"set_category",
  "args":{"tx_id":"00000000-0000-4000-b740-100000000005","category_id":"00000000-0000-4000-b740-c00000000002","base_version":1,
          "apply_to_similar":true,"similar_ids":["00000000-0000-4000-b740-100000000009","00000000-0000-4000-b740-100000000014","00000000-0000-4000-b740-100000000006"],
          "create_rule":true,"rule":{"id":"00000000-0000-7000-b740-0000000000a1","field":"remittance","type":"contains","pattern":"BOUTIQUE NDIAYE"}}}]')
  ->'results'->0->'result'->>'updated_count', '3', 'tx + similar rows only (taxi row ignored)');
select is((select category_id || '/' || category_source from core.transactions where id = '00000000-0000-4000-b740-100000000009'),
          'u:00000000-0000-4000-b740-c00000000002/user', 'similar row filed by the user');
select is((select category_id from core.transactions where id = '00000000-0000-4000-b740-100000000006'), 'transport', 'non-similar id untouched');
reset role;
select is((select category_id from core.match_categories('00000000-0000-4000-b740-00000000000a',
             '[{"id":"x","cp_key":"n:x","text":"achat boutique ndiaye dakar","mcc":null,"op":null}]')),
          'u:00000000-0000-4000-b740-c00000000002', 'rule in capitals matches folded text');
set local role authenticated;
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000011","rpc":"set_category","args":{}}]')
  ->'results'->0->>'status', 'duplicate', 'replay of the same client id');
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000012","rpc":"set_category",
  "args":{"tx_id":"00000000-0000-4000-b740-100000000004","category_id":"housing","base_version":99}}]')
  ->'results'->0->>'status', 'conflict', 'stale base_version → conflict');

-- ── rules ─────────────────────────────────────────────────────────────────
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000020","rpc":"upsert_rule",
  "args":{"id":"00000000-0000-7000-b740-0000000000a1","field":"remittance","type":"contains","pattern":"NDIAYE","category_id":"groceries"}}]')
  ->'results'->0->>'status', 'applied', 'edit rule');
select is((select pattern || '>' || category_id from core.cat_rules where id = '00000000-0000-7000-b740-0000000000a1'), 'NDIAYE>groceries', 'rule stored as typed');
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000021","rpc":"delete_rule","args":{"id":"00000000-0000-7000-b740-0000000000a1"}}]')
  ->'results'->0->>'status', 'applied', 'delete rule');

-- ── hide a user category: operations move ─────────────────────────────────
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000030","rpc":"upsert_category",
  "args":{"id":"00000000-0000-4000-b740-c00000000001","parent_id":null,"name":"Tontine","hidden":true,"move_to":"savings"}}]')
  ->'results'->0->'result'->>'moved', '3', 'hiding moves the family''s operations');

-- ── other user ────────────────────────────────────────────────────────────
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b740-00000000000b","role":"authenticated"}';
select throws_ok($$select api.get_transaction('00000000-0000-4000-b740-100000000005')$$, 'PGRST', null, 'other user: not found');
select is(api.apply_mutations('[{"client_id":"00000000-0000-7000-b740-000000000040","rpc":"upsert_category",
  "args":{"id":"00000000-0000-4000-b740-c00000000001","parent_id":null,"name":"Volé","hidden":false}}]')
  ->'results'->0->>'status', 'rejected', 'other user cannot edit the category');

select * from finish();
rollback;
