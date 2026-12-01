-- B8.2: P3 add trade (API.md §2.4 add_trade, §2.11 apply_mutations route).
--   api.add_trade      — idempotent on the outbox client_id; checks instrument, date, quantity, price,
--                        currency (one currency per position) and sale ≤ held (splits after the trade
--                        date applied like core.position_of); returns {status, reason_key?, position}.
--                        The core.trades trigger enqueues the batch recompute (B4).
--   apply_mutations    — + add_trade (rejected trades come back with their reason_key).

create function api.add_trade(p_client_id uuid, p_id uuid, p_instrument_id text, p_side text, p_trade_date date,
                              p_quantity numeric, p_price_minor bigint, p_currency text,
                              p_fees_minor bigint default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_res jsonb; i mkt.instruments; v_pos jsonb; v_held numeric; v_f numeric;
        v_ccy text; v_id uuid := coalesce(p_id, p_client_id);
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  if p_client_id is null then perform core.api_error('INVALID', 'trade.invalid'); end if;
  select result into v_res from ops.idempotency where client_id = p_client_id and user_id = uid;
  if found then return v_res; end if;

  select * into i from mkt.instruments where id = p_instrument_id;
  if i.id is null or not i.active or i.frequency = 'peg' or i.asset_class = 'fx' then
    perform core.api_error('INVALID', 'trade.instrument');
  end if;
  if p_side is null or p_side not in ('buy', 'sell') or p_quantity is null or p_quantity <= 0
     or p_quantity >= 1e18 or p_price_minor is null or p_price_minor < 0
     or coalesce(p_fees_minor, 0) < 0 or p_currency is null or p_currency not in ('XOF','XAF','EUR','USD') then
    perform core.api_error('INVALID', 'trade.invalid');
  end if;
  if p_trade_date is null or p_trade_date > current_date + 1 or p_trade_date < date '1970-01-01' then
    perform core.api_error('INVALID', 'trade.date');
  end if;

  -- serialise this user's trades on the instrument (sale check reads the position)
  perform pg_advisory_xact_lock(hashtextextended(uid::text || ':' || i.id, 0));
  select t.currency into v_ccy from core.trades t
   where t.user_id = uid and t.instrument_id = i.id order by t.trade_date desc, t.created_at desc limit 1;
  if v_ccy is not null and v_ccy <> p_currency then
    v_res := jsonb_build_object('status', 'rejected', 'reason_key', 'trade.currency', 'currency', v_ccy);
  elsif p_side = 'sell' then
    v_pos := core.position_of(uid, i.id);
    v_held := coalesce((v_pos ->> 'qty')::numeric, 0);
    select coalesce(exp(sum(ln(ca.ratio))), 1) into v_f from core.corporate_actions ca
     where ca.instrument_id = i.id and ca.kind = 'split' and ca.ex_date > p_trade_date
       and (ca.user_id is null or ca.user_id = uid);
    if p_quantity * v_f > v_held + 1e-9 then
      v_res := jsonb_build_object('status', 'rejected', 'reason_key', 'trade.sale_exceeds', 'held', round(v_held, 10));
    end if;
  end if;

  if v_res is null then
    if exists (select 1 from core.trades where id = v_id) then
      perform core.api_error('CONFLICT', 'trade.exists');
    end if;
    insert into core.trades (id, user_id, instrument_id, side, trade_date, quantity, price_minor, currency, fees_minor, source)
    values (v_id, uid, i.id, p_side, p_trade_date, p_quantity, p_price_minor, p_currency, coalesce(p_fees_minor, 0), 'manual');
    v_res := jsonb_build_object('status', 'applied', 'id', v_id, 'position', core.position_of(uid, i.id));
  end if;
  insert into ops.idempotency (client_id, user_id, rpc, result) values (p_client_id, uid, 'add_trade', v_res);
  return v_res;
end $$;

-- ── apply_mutations: + add_trade ─────────────────────────────────────────
create or replace function api.apply_mutations(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); it jsonb; a jsonb; v_cid uuid; v_rpc text; r jsonb; v_out jsonb := '[]'::jsonb;
        v_msg text; v_code text; v_seen boolean;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 20 then
    perform core.api_error('INVALID', 'mutations.invalid');
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    v_rpc := it->>'rpc'; a := coalesce(it->'args', '{}'::jsonb);
    begin
      v_cid := (it->>'client_id')::uuid;
    exception when others then v_cid := null; end;
    if v_cid is null then
      v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', it->>'client_id', 'status', 'rejected',
                                                             'reason_key', 'mutations.invalid'));
      continue;
    end if;
    v_seen := exists (select 1 from ops.idempotency where client_id = v_cid and user_id = uid);
    begin
      r := case v_rpc
        when 'update_settings' then api.update_settings(v_cid, a->'settings')
        when 'upsert_debt' then api.upsert_debt(v_cid, (a->>'id')::uuid, a->>'name', a->>'currency',
               (a->>'principal_minor')::bigint, (a->>'balance_minor')::bigint, a->>'lender',
               (a->>'annual_rate_bp')::int, (a->>'monthly_payment_minor')::bigint, (a->>'start_date')::date,
               (a->>'end_date')::date, (a->>'base_version')::int)
        when 'save_questionnaire' then api.save_questionnaire(a->>'section', a->'answers', coalesce((a->>'version')::int, 1))
        when 'record_consents' then core.record_consents_once(v_cid, a->'items')
        when 'set_category' then api.set_category(v_cid, (a->>'tx_id')::uuid, a->>'category_id', (a->>'base_version')::int,
               coalesce((select array_agg(value::uuid) from jsonb_array_elements_text(
                           case when jsonb_typeof(a->'similar_ids') = 'array' then a->'similar_ids' else '[]' end)), '{}'),
               coalesce((a->>'create_rule')::boolean, false),
               case when jsonb_typeof(a->'rule') = 'object' then a->'rule' end)
        when 'upsert_rule' then api.upsert_rule(v_cid, (a->>'id')::uuid, a->>'field', a->>'type', a->>'pattern', a->>'category_id')
        when 'delete_rule' then api.delete_rule(v_cid, (a->>'id')::uuid)
        when 'upsert_category' then api.upsert_category(v_cid, a->>'id', a->>'parent_id', a->>'name', a->>'badge',
               coalesce((a->>'hidden')::boolean, false), a->>'move_to')
        when 'upsert_budget' then api.upsert_budget(v_cid, (a->>'id')::uuid, a->>'category_id', (a->>'amount')::bigint,
               a->>'month', (a->>'base_version')::int)
        when 'delete_budget' then api.delete_budget(v_cid, (a->>'id')::uuid)
        when 'add_trade' then api.add_trade(v_cid, (a->>'id')::uuid, a->>'instrument_id', a->>'side',
               (a->>'trade_date')::date, (a->>'quantity')::numeric, (a->>'price_minor')::bigint, a->>'currency',
               coalesce((a->>'fees_minor')::bigint, 0))
        else null end;
      if r is null then
        v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', v_cid, 'status', 'rejected',
                                                               'reason_key', 'mutations.unknown_rpc'));
      elsif r->>'status' = 'conflict' then
        v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', v_cid, 'status', 'conflict',
                                                               'current', r->'current'));
      elsif r->>'status' = 'rejected' then
        v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', v_cid, 'status', 'rejected',
                                                               'reason_key', r->>'reason_key', 'result', r));
      else
        v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', v_cid,
                   'status', case when v_seen then 'duplicate' else 'applied' end, 'result', r));
      end if;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_code = returned_sqlstate;
      v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', v_cid, 'status', 'rejected',
                 'reason_key', case when v_code = 'PGRST' then coalesce((v_msg::jsonb)->>'message', 'mutations.rejected')
                                    else 'mutations.rejected' end));
    end;
  end loop;
  return jsonb_build_object('results', v_out);
end $$;

revoke execute on all functions in schema api, core, ref, mkt, analytics, ops, sim from public;
grant execute on function api.add_trade(uuid, uuid, text, text, date, numeric, bigint, text, bigint),
  api.apply_mutations(jsonb) to authenticated;
