-- B8.3: P4 real estate (API.md §2.4 upsert_real_estate / add_valuation, §2.11 apply_mutations routes).
--   api.upsert_real_estate — create (first valuation required, same transaction) or edit name / country
--                            (optimistic row_version like upsert_debt); the currency is fixed once the
--                            property exists (its valuations are in that currency) → rejected
--                            `real_estate.currency`. Idempotent on the outbox client_id.
--   api.add_valuation      — "Nouvelle estimation": append-only value + date (≤ tomorrow) on an own
--                            property; idempotent on the client_id. The valuations trigger enqueues the
--                            batch recompute (B4).
--   apply_mutations        — + upsert_real_estate, add_valuation (rejected ones keep their reason_key).

create function api.upsert_real_estate(p_client_id uuid, p_id uuid, p_name text, p_country text, p_currency text,
                                       p_value_minor bigint default null, p_valued_on date default null,
                                       p_base_version int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_res jsonb; r core.real_estate; v_country text := nullif(upper(trim(p_country)), '');
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  if p_client_id is null then perform core.api_error('INVALID', 'real_estate.invalid'); end if;
  select result into v_res from ops.idempotency where client_id = p_client_id and user_id = uid;
  if found then return v_res; end if;
  if p_id is null or coalesce(length(trim(p_name)), 0) not between 1 and 80
     or p_currency is null or p_currency not in ('XOF','XAF','EUR','USD')
     or (v_country is not null and not exists (select 1 from ref.countries c where c.iso2 = v_country))
     or (p_value_minor is not null and (p_value_minor < 0 or p_value_minor >= 1e15))
     or ((p_value_minor is null) <> (p_valued_on is null)) then
    perform core.api_error('INVALID', 'real_estate.invalid');
  end if;
  if p_valued_on is not null and (p_valued_on > current_date + 1 or p_valued_on < date '1900-01-01') then
    perform core.api_error('INVALID', 'real_estate.date');
  end if;

  select * into r from core.real_estate where id = p_id for update;
  if found and r.user_id <> uid then perform core.api_error('NOT_FOUND', 'real_estate.not_found'); end if;
  if found and p_base_version is not null and r.row_version <> p_base_version then
    v_res := jsonb_build_object('status', 'conflict', 'current', to_jsonb(r) - 'user_id');
  elsif found and r.currency <> p_currency then
    v_res := jsonb_build_object('status', 'rejected', 'reason_key', 'real_estate.currency', 'currency', r.currency);
  elsif found then
    update core.real_estate set name = trim(p_name), country = v_country, row_version = row_version + 1
     where id = p_id returning * into r;
    if p_value_minor is not null then
      insert into core.real_estate_valuations (id, real_estate_id, value_minor, valued_on)
      values (p_client_id, r.id, p_value_minor, p_valued_on);
    end if;
    v_res := jsonb_build_object('status', 'applied', 'id', r.id, 'row_version', r.row_version);
  elsif p_value_minor is null then
    v_res := jsonb_build_object('status', 'rejected', 'reason_key', 'real_estate.value_required');
  else
    insert into core.real_estate (id, user_id, name, country, currency)
    values (p_id, uid, trim(p_name), v_country, p_currency) returning * into r;
    insert into core.real_estate_valuations (id, real_estate_id, value_minor, valued_on)
    values (p_client_id, r.id, p_value_minor, p_valued_on);
    v_res := jsonb_build_object('status', 'applied', 'id', r.id, 'row_version', r.row_version);
  end if;
  insert into ops.idempotency (client_id, user_id, rpc, result) values (p_client_id, uid, 'upsert_real_estate', v_res);
  return v_res;
end $$;

create function api.add_valuation(p_client_id uuid, p_real_estate_id uuid, p_value_minor bigint, p_valued_on date)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_res jsonb; r core.real_estate;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  if p_client_id is null then perform core.api_error('INVALID', 'real_estate.invalid'); end if;
  select result into v_res from ops.idempotency where client_id = p_client_id and user_id = uid;
  if found then return v_res; end if;
  if p_value_minor is null or p_value_minor < 0 or p_value_minor >= 1e15 then
    perform core.api_error('INVALID', 'real_estate.invalid');
  end if;
  if p_valued_on is null or p_valued_on > current_date + 1 or p_valued_on < date '1900-01-01' then
    perform core.api_error('INVALID', 'real_estate.date');
  end if;
  select * into r from core.real_estate where id = p_real_estate_id;
  if not found or r.user_id <> uid then perform core.api_error('NOT_FOUND', 'real_estate.not_found'); end if;
  insert into core.real_estate_valuations (id, real_estate_id, value_minor, valued_on)
  values (p_client_id, r.id, p_value_minor, p_valued_on);
  v_res := jsonb_build_object('status', 'applied', 'id', p_client_id, 'real_estate_id', r.id,
                              'value', jsonb_build_object('m', p_value_minor, 'c', r.currency), 'valued_on', p_valued_on);
  insert into ops.idempotency (client_id, user_id, rpc, result) values (p_client_id, uid, 'add_valuation', v_res);
  return v_res;
end $$;

-- ── apply_mutations: + upsert_real_estate, add_valuation ─────────────────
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
        when 'upsert_real_estate' then api.upsert_real_estate(v_cid, (a->>'id')::uuid, a->>'name', a->>'country',
               a->>'currency', (a->>'value_minor')::bigint, (a->>'valued_on')::date, (a->>'base_version')::int)
        when 'add_valuation' then api.add_valuation(v_cid, (a->>'real_estate_id')::uuid, (a->>'value_minor')::bigint,
               (a->>'valued_on')::date)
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
grant execute on function api.upsert_real_estate(uuid, uuid, text, text, text, bigint, date, int),
  api.add_valuation(uuid, uuid, bigint, date), api.apply_mutations(jsonb) to authenticated;
revoke all on function api.upsert_real_estate(uuid, uuid, text, text, text, bigint, date, int),
  api.add_valuation(uuid, uuid, bigint, date) from anon;
