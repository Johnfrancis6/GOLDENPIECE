-- B8.2: api.add_trade + apply_mutations route (P3): buy, idempotent replay, sale ≤ held (splits),
-- one currency per position, invalid input, unknown instrument, other user's position untouched.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;
grant usage on schema extensions to anon, authenticated;
select plan(16);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at) values
 ('00000000-0000-4000-b820-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b82a@test.invalid', '{}', false, now(), now()),
 ('00000000-0000-4000-b820-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b82b@test.invalid', '{}', false, now(), now());
-- a split of 2 on SPY after the first buy, private to user A
insert into core.corporate_actions (user_id, instrument_id, kind, ex_date, ratio) values
 ('00000000-0000-4000-b820-00000000000a', 'SPY', 'split', current_date - 5, 2);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b820-00000000000a","role":"authenticated"}';

create temp table r1 on commit drop as
  select api.add_trade('00000000-0000-4000-b820-0000000000c1', '00000000-0000-4000-b820-0000000000f1', 'SPY', 'buy',
                       current_date - 10, 10, 50000, 'USD', 100) as x;
select is((select x ->> 'status' from r1), 'applied', 'buy applied');
select is((select (x -> 'position' ->> 'qty')::numeric from r1), 20::numeric, 'position after the split: 10 × 2 = 20');
select is((select x ->> 'id' from r1), '00000000-0000-4000-b820-0000000000f1', 'trade id = the client id given');
select is(api.add_trade('00000000-0000-4000-b820-0000000000c1', '00000000-0000-4000-b820-0000000000f1', 'SPY', 'buy',
                        current_date - 10, 10, 50000, 'USD', 100) ->> 'status', 'applied', 'replay returns the stored result');
select is((select count(*) from core.trades where user_id = '00000000-0000-4000-b820-00000000000a')::int, 1, 'replay inserts nothing');

select is(api.add_trade('00000000-0000-4000-b820-0000000000c2', null, 'SPY', 'sell', current_date - 8, 11, 52000, 'USD')
          ->> 'reason_key', 'trade.sale_exceeds', 'sale before the split: 11 × 2 = 22 > 20 refused');
select is(api.add_trade('00000000-0000-4000-b820-0000000000c3', null, 'SPY', 'sell', current_date, 20, 30000, 'USD')
          ->> 'status', 'applied', 'sale of all 20 after the split');
select is((api.get_asset('SPY', '3M') -> 'data' -> 'my_position' ->> 'qty')::numeric, 0::numeric, 'position closed (get_asset my_position)');
select is(api.add_trade('00000000-0000-4000-b820-0000000000c4', null, 'SPY', 'sell', current_date, 1, 30000, 'USD')
          ->> 'reason_key', 'trade.sale_exceeds', 'nothing held: sale refused');
select is(api.add_trade('00000000-0000-4000-b820-0000000000c5', null, 'SPY', 'buy', current_date, 1, 30000, 'EUR')
          ->> 'reason_key', 'trade.currency', 'second currency on one position refused');
select throws_ok($$select api.add_trade('00000000-0000-4000-b820-0000000000c6', null, 'SPY', 'buy', current_date, 0, 30000, 'USD')$$,
                 'PGRST', null, 'quantity 0 invalid');
select throws_ok($$select api.add_trade('00000000-0000-4000-b820-0000000000c7', null, 'NOPE', 'buy', current_date, 1, 1, 'USD')$$,
                 'PGRST', null, 'unknown instrument');
select throws_ok($$select api.add_trade('00000000-0000-4000-b820-0000000000c8', null, 'BTC', 'buy', current_date + 30, 1, 1, 'USD')$$,
                 'PGRST', null, 'future date refused');

-- outbox route: fractional crypto buy applied, an oversell comes back rejected with its reason
create temp table m on commit drop as select api.apply_mutations(jsonb_build_array(
  jsonb_build_object('client_id', '00000000-0000-4000-b820-0000000000d1', 'rpc', 'add_trade', 'args', jsonb_build_object(
    'id', '00000000-0000-4000-b820-0000000000d1', 'instrument_id', 'BTC', 'side', 'buy', 'trade_date', current_date - 1,
    'quantity', 0.0125, 'price_minor', 9000000, 'currency', 'USD', 'fees_minor', 0)),
  jsonb_build_object('client_id', '00000000-0000-4000-b820-0000000000d2', 'rpc', 'add_trade', 'args', jsonb_build_object(
    'instrument_id', 'BTC', 'side', 'sell', 'trade_date', current_date, 'quantity', 1, 'price_minor', 9000000, 'currency', 'USD'))
)) -> 'results' as x;
select is((select x -> 0 ->> 'status' from m), 'applied', 'route: buy applied');
select is((select x -> 1 ->> 'reason_key' from m), 'trade.sale_exceeds', 'route: oversell rejected with its reason');

-- user B sees none of A's trades
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b820-00000000000b","role":"authenticated"}';
select is(api.add_trade('00000000-0000-4000-b820-0000000000e1', null, 'BTC', 'sell', current_date, 0.001, 1, 'USD')
          ->> 'reason_key', 'trade.sale_exceeds', 'user B holds no BTC');

select * from finish();
rollback;
