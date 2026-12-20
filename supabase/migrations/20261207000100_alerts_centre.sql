-- B8.5 alerts centre (S6, B13, B14, B15).
--  * ref.banks.phone: the number "Appeler ma banque" dials (B14). Fictitious banks keep it null
--    (B14 "no bank phone" state); a real bank fills it.
--  * api.get_alert: + tx.account (B13 "Compte"), bank{id, name, phone} (B14), answered{answer, at,
--    device_id} (B13 "déjà répondu sur un autre appareil").
--  * api.apply_mutations routes answer_alert {alert_id, answer, device_id} (B13 offline answers).

alter table ref.banks add column if not exists phone text;

create or replace function api.get_alert(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); al core.alerts; sc core.scores; v_bank jsonb; v_dev text;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select * into al from core.alerts where id = p_id and user_id = uid;
  if not found then perform core.api_error('NOT_FOUND', 'alert.not_found'); end if;
  select * into sc from core.scores where id = al.score_id;
  select jsonb_build_object('id', b.id, 'name', b.name, 'phone', b.phone) into v_bank from ref.banks b where b.id = al.bank_id;
  if al.user_answer is not null then
    select l.detail ->> 'device_id' into v_dev from ops.audit_log l
     where l.action = 'alert.answer' and l.target = al.id::text and l.actor = uid order by l.id desc limit 1;
  end if;
  return core.alert_item(al) || jsonb_build_object(
    'tx', case when al.transaction_id is not null then core.alert_tx(al.transaction_id) end,
    'bank', v_bank,
    'answered', case when al.user_answer is not null then
      jsonb_build_object('answer', al.user_answer, 'at', al.answered_at, 'device_id', v_dev) end,
    'score_breakdown', case when sc.id is not null then jsonb_build_object('a_thr', sc.a_thr, 'a_if', sc.a_if,
      'f', sc.f, 'm', sc.m, 'learning', sc.learning,
      'reasons', sc.reasons, 'bumps', coalesce(sc.features -> 'bumps', '[]')) end,
    'timeline', core.alert_timeline(al));
end $$;

-- ── apply_mutations: + answer_alert (B13 answers queued offline) ─────────────────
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
        when 'answer_alert' then api.answer_alert(v_cid, (a->>'alert_id')::uuid, a->>'answer', (a->>'device_id')::uuid)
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
grant execute on function api.get_alert(uuid), api.apply_mutations(jsonb) to authenticated;
revoke all on function api.get_alert(uuid), api.apply_mutations(jsonb) from anon;
