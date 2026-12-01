-- B7.5: budgets (S5 D3, B6, B18 budget form, N 5a / 5b). API.md §2.6.
--
-- A budget is set on a top-level spending category (ref root other than
-- income / savings, or a top-level user category 'u:<uuid>'). Its "spent"
-- is the S5 by_category spent of that root (core.spending_data, same
-- definitions as get_spending and the app), so D3, Aperçu and Home agree.
-- month null = recurring (every month); month set = override for that month.
-- Thresholds 80 % / 100 % raise one 'budget' alert each per budget and month
-- (notified_80 / notified_100 hold the month); an edit that drops below
-- re-arms them (design N §4).

-- Budgetable category for this user.
create function core.budget_cat_ok(p_user uuid, p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_id is not null and core.cat_ok(p_user, p_id) and core.cat_root(p_user, p_id) = p_id
         and p_id not in ('income', 'savings')
$$;

-- Budgets that apply to a month ('YYYY-MM', default: current local month), with their spent.
-- {month, closed, ref_currency, spent, budgeted, left, items[{id, category_id, amount, spent, left, pct, state,
--  recurring, month, row_version}]} — items highest percentage first (B6 §4).
create function core.budget_status(p_user uuid, p_month text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_tz text; v_ref text; v_month text; v_m date; s jsonb; v jsonb;
begin
  select timezone, ref_currency into v_tz, v_ref from core.profiles where user_id = p_user;
  v_month := coalesce(p_month, to_char(now() at time zone v_tz, 'YYYY-MM'));
  if v_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then perform core.api_error('INVALID', 'spending.bad_month'); end if;
  v_m := to_date(v_month || '-01', 'YYYY-MM-DD');
  if not exists (select 1 from core.budgets where user_id = p_user and (month is null or month = v_m)) then
    return jsonb_build_object('month', v_month, 'ref_currency', v_ref, 'spent', 0, 'budgeted', 0, 'left', 0,
                              'items', '[]'::jsonb);
  end if;
  s := core.spending_data(p_user, v_month);
  with b as (
    select distinct on (category_id) id, category_id, recurring, month, row_version,
           coalesce(core.conv_minor(amount_minor, currency, v_ref), amount_minor) amt
    from core.budgets where user_id = p_user and (month = v_m or (month is null and recurring))
    order by category_id, month nulls last
  ), x as (
    select b.*, coalesce((select (e->>'spent')::bigint from jsonb_array_elements(s->'by_category') e
                          where e->>'category_id' = b.category_id), 0) spent
    from b
  ), y as (
    select x.*, round(x.spent * 100.0 / x.amt)::int pct from x
  )
  select jsonb_build_object('month', v_month, 'closed', s->'closed', 'ref_currency', v_ref,
           'spent', coalesce(sum(spent), 0), 'budgeted', coalesce(sum(amt), 0), 'left', coalesce(sum(amt) - sum(spent), 0),
           'items', coalesce(jsonb_agg(jsonb_build_object('id', id, 'category_id', category_id, 'amount', amt,
                      'spent', spent, 'left', amt - spent, 'pct', pct,
                      'state', case when pct >= 100 then '100' when pct >= 80 then '80' else 'ok' end,
                      'recurring', month is null, 'month', to_char(month, 'YYYY-MM'), 'row_version', row_version)
                    order by spent::numeric / amt desc, category_id), '[]'::jsonb))
  into v from y;
  return v;
end $$;

create function api.get_budgets(p_month text default null, p_etag text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  return core.envelope(p_etag, core.budget_status(uid, p_month));
end $$;

-- Home (B6 §1): {month, spent, budgeted, left, worst{category_id, pct, spent, budgeted, left}} or null.
create function core.home_budget(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when jsonb_array_length(s->'items') = 0 then null else jsonb_build_object(
    'month', s->'month', 'spent', s->'spent', 'budgeted', s->'budgeted', 'left', s->'left',
    'worst', (select jsonb_build_object('category_id', w->'category_id', 'pct', w->'pct', 'spent', w->'spent',
                     'budgeted', w->'amount', 'left', w->'left') from jsonb_array_elements(s->'items') w limit 1)) end
  from (select core.budget_status(p_user) s) q
$$;

-- Raise the 80 / 100 % alerts of the current month (once each per budget and month);
-- close budget alerts of past months. Returns the number of alerts raised.
create function core.check_budgets(p_user uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare s jsonb; it jsonb; v_m date; v_month text; v_pct int; v_n int := 0; b core.budgets; v_tz text; v_kind int;
begin
  if not exists (select 1 from core.budgets where user_id = p_user) then return 0; end if;
  select timezone into v_tz from core.profiles where user_id = p_user;
  v_month := to_char(now() at time zone v_tz, 'YYYY-MM');
  v_m := to_date(v_month || '-01', 'YYYY-MM-DD');
  update core.alerts set status = 'closed'
   where user_id = p_user and kind = 'budget' and status = 'open' and reasons -> 0 -> 'params' ->> 'month' <> v_month;
  s := core.budget_status(p_user, v_month);
  for it in select value from jsonb_array_elements(s->'items') loop
    v_pct := (it->>'pct')::int;
    continue when v_pct < 80;
    select * into b from core.budgets where id = (it->>'id')::uuid for update;
    v_kind := case when v_pct >= 100 and b.notified_100 is distinct from v_m then 100
                   when v_pct < 100 and b.notified_80 is distinct from v_m then 80 end;
    continue when v_kind is null;
    update core.budgets set notified_80 = v_m, notified_100 = case when v_kind = 100 then v_m else notified_100 end
     where id = b.id;
    update core.alerts set status = 'closed'
     where user_id = p_user and kind = 'budget' and status = 'open' and reasons -> 0 -> 'params' ->> 'budget_id' = b.id::text;
    insert into core.alerts (user_id, kind, band, status, reasons)
    values (p_user, 'budget', 'info', 'open', jsonb_build_array(jsonb_build_object('code', 'budget' || v_kind,
      'params', jsonb_build_object('budget_id', b.id, 'category', it->>'category_id', 'pct', v_pct, 'month', v_month,
        'last_day', to_char((v_m + interval '1 month - 1 day')::date, 'YYYY-MM-DD'),
        'budgeted', (it->>'amount')::bigint, 'left', (it->>'left')::bigint, 'currency', s->>'ref_currency'))));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- New / changed operations re-check the budgets of their users (ingest, set_category, sim).
create function core.tx_check_budgets() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in select distinct n.user_id from new_rows n
           where exists (select 1 from core.budgets b where b.user_id = n.user_id) loop
    perform core.check_budgets(u);
  end loop;
  return null;
end $$;
create trigger check_budgets_ins after insert on core.transactions
  referencing new table as new_rows for each statement execute function core.tx_check_budgets();
create trigger check_budgets_upd after update on core.transactions
  referencing new table as new_rows for each statement execute function core.tx_check_budgets();

-- ── upsert_budget / delete_budget (B18 budget form) ──────────────────────
create function api.upsert_budget(p_client_id uuid, p_id uuid, p_category_id text, p_amount bigint,
                                  p_month text default null, p_base_version int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_res jsonb; v_cat text := core.cat_id(p_category_id); b core.budgets; v_m date;
        v_ref text; v_tz text; v_pct int; v_cur text;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select result into v_res from ops.idempotency where client_id = p_client_id and user_id = uid;
  if found then return v_res; end if;
  if p_id is null or p_amount is null or p_amount <= 0 or p_amount > 1000000000000 then
    perform core.api_error('INVALID', 'budget.amount');
  end if;
  if p_month is not null and p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then perform core.api_error('INVALID', 'spending.bad_month'); end if;
  v_m := case when p_month is not null then to_date(p_month || '-01', 'YYYY-MM-DD') end;
  if not core.budget_cat_ok(uid, v_cat) then perform core.api_error('INVALID', 'budget.category'); end if;
  select ref_currency, timezone into v_ref, v_tz from core.profiles where user_id = uid;
  select * into b from core.budgets where id = p_id for update;
  if found and b.user_id <> uid then perform core.api_error('NOT_FOUND', 'budget.not_found'); end if;
  if exists (select 1 from core.budgets o where o.user_id = uid and o.category_id = v_cat
               and o.month is not distinct from v_m and o.id <> p_id) then
    perform core.api_error('INVALID', 'budget.exists');
  end if;
  if b.id is not null and p_base_version is not null and b.row_version <> p_base_version then
    v_res := jsonb_build_object('status', 'conflict', 'current', jsonb_build_object('id', b.id,
               'category_id', b.category_id, 'amount', b.amount_minor, 'currency', b.currency,
               'month', to_char(b.month, 'YYYY-MM'), 'row_version', b.row_version));
  else
    if b.id is not null then
      update core.budgets set category_id = v_cat, amount_minor = p_amount, currency = v_ref, month = v_m,
             recurring = v_m is null where id = p_id returning * into b;
    else
      insert into core.budgets (id, user_id, category_id, amount_minor, currency, recurring, month)
      values (p_id, uid, v_cat, p_amount, v_ref, v_m is null, v_m) returning * into b;
    end if;
    -- re-arm (N §4): below 80 % → both thresholds again; below 100 % → the 100 % one.
    v_cur := to_char(now() at time zone v_tz, 'YYYY-MM');
    select (e->>'pct')::int into v_pct from jsonb_array_elements(core.budget_status(uid, v_cur)->'items') e
     where e->>'id' = b.id::text;
    if v_pct is not null and v_pct < 100 then
      update core.budgets set notified_100 = null, notified_80 = case when v_pct < 80 then null else notified_80 end
       where id = b.id returning * into b;
      update core.alerts set status = 'closed'
       where user_id = uid and kind = 'budget' and status = 'open' and reasons -> 0 -> 'params' ->> 'budget_id' = b.id::text
         and (v_pct < 80 or (reasons -> 0 -> 'params' ->> 'pct')::int >= 100);
    end if;
    perform core.check_budgets(uid);
    select * into b from core.budgets where id = b.id;
    v_res := jsonb_build_object('status', 'applied', 'id', b.id, 'row_version', b.row_version);
  end if;
  insert into ops.idempotency (client_id, user_id, rpc, result) values (p_client_id, uid, 'upsert_budget', v_res);
  return v_res;
end $$;

create function api.delete_budget(p_client_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_res jsonb; v_n int;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select result into v_res from ops.idempotency where client_id = p_client_id and user_id = uid;
  if found then return v_res; end if;
  update core.alerts set status = 'closed'
   where user_id = uid and kind = 'budget' and status = 'open' and reasons -> 0 -> 'params' ->> 'budget_id' = p_id::text;
  delete from core.budgets where id = p_id and user_id = uid;
  get diagnostics v_n = row_count;
  v_res := jsonb_build_object('status', 'applied', 'deleted', v_n);
  insert into ops.idempotency (client_id, user_id, rpc, result) values (p_client_id, uid, 'delete_budget', v_res);
  return v_res;
end $$;

-- ── notification payload: budget args (N 5a / 5b: category, pct, month, last_day; amounts when visible) ──
create or replace function ops.notify_payload(p_alert uuid, p_type text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  al core.alerts; p core.profiles; t core.transactions; a core.accounts; m core.tx_momo; v_grp text;
  v_reason jsonb := '{}'; v_bud boolean := p_type like 'budget%';
begin
  select * into al from core.alerts where id = p_alert;
  select * into p from core.profiles where user_id = al.user_id;
  select * into t from core.transactions where id = al.transaction_id;
  select * into a from core.accounts where id = t.account_id;
  select * into m from core.tx_momo where transaction_id = t.id;
  v_grp := core.op_group(m.op_type, t.btc_family, t.btc_subfamily);
  if jsonb_typeof(al.reasons) = 'array' and jsonb_array_length(al.reasons) > 0 then v_reason := al.reasons -> 0 -> 'params'; end if;
  return jsonb_build_object(
    'type', p_type,
    'channel', case when p_type = 'conc' then 'markets' when v_bud then 'budgets' else 'security' end,
    'alert_id', al.id,
    'title_key', 'N.' || p_type || '.title',
    'silent', p_type = 'learning',
    'args', jsonb_strip_nulls(jsonb_build_object(
      'op_type', case when t.id is not null then coalesce(m.op_type, v_grp) end,
      'operator', coalesce((select name from ref.operators where id = a.operator),
                           (select name from ref.banks where id = a.bank_id), a.institution),
      'payee_short', core.payee_short(t.cp_name, v_grp),
      'time', to_char(t.booking_ts at time zone p.timezone, 'HH24:MI'),
      'bank', (select name from ref.banks where id = al.bank_id),
      'category', coalesce(v_reason ->> 'category', t.category_id),
      'asset', v_reason ->> 'asset', 'share', v_reason -> 'share', 'threshold', v_reason -> 'threshold',
      'pct', case when v_bud then v_reason -> 'pct' end,
      'month', case when v_bud then v_reason ->> 'month' end,
      'last_day', case when v_bud then v_reason ->> 'last_day' end,
      'left', case when v_bud and not p.hide_amounts_in_push
                   then jsonb_build_object('m', (v_reason ->> 'left')::bigint, 'c', v_reason ->> 'currency') end,
      'budgeted', case when v_bud and not p.hide_amounts_in_push
                       then jsonb_build_object('m', (v_reason ->> 'budgeted')::bigint, 'c', v_reason ->> 'currency') end,
      'amount', case when not p.hide_amounts_in_push and t.id is not null and p_type not in ('fraud', 'conc')
                     then jsonb_build_object('m', t.amount_minor, 'c', t.currency) end)),
    'sent_at', now());
end $$;

-- ── get_home: budget block = core.home_budget (same spent as S5 / D3) ────
create or replace function api.get_home(p_etag text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); pr core.profiles; v jsonb; v_nw jsonb; v_month date; v_m0 timestamptz; v_m1 timestamptz;
        v_prev_day bigint; v_prev_month bigint; v_net bigint; v_usd numeric;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select * into pr from core.profiles where user_id = uid;
  if pr.user_id is null then perform core.api_error('NOT_FOUND', 'profile.missing'); end if;
  v_month := date_trunc('month', now() at time zone pr.timezone)::date;
  v_m0 := v_month::timestamp at time zone pr.timezone;
  v_m1 := (v_month + interval '1 month')::timestamp at time zone pr.timezone;
  v_nw := core.networth_live(uid, pr.ref_currency);
  v_net := (v_nw ->> 'net')::bigint;
  select net_minor into v_prev_day from analytics.networth_daily
   where user_id = uid and ref_currency = pr.ref_currency and d < (now() at time zone pr.timezone)::date order by d desc limit 1;
  select net_minor into v_prev_month from analytics.networth_daily
   where user_id = uid and ref_currency = pr.ref_currency and d <= (now() at time zone pr.timezone)::date - 30 order by d desc limit 1;
  v_usd := (select rate from mkt.fx_latest where quote = 'USD');

  v := jsonb_build_object(
    'ref_currency', pr.ref_currency,
    'networth', jsonb_build_object('net', v_net, 'assets', (v_nw ->> 'assets')::bigint,
        'liabilities', (v_nw ->> 'liabilities')::bigint,
        'change_day', case when v_prev_day is not null then jsonb_build_object('abs', v_net - v_prev_day,
            'pct', case when v_prev_day <> 0 then round((v_net - v_prev_day)::numeric / abs(v_prev_day) * 100, 2) end) end,
        'change_month', case when v_prev_month is not null then jsonb_build_object('abs', v_net - v_prev_month,
            'pct', case when v_prev_month <> 0 then round((v_net - v_prev_month)::numeric / abs(v_prev_month) * 100, 2) end) end,
        'series_as_of', (select max(d) from analytics.networth_daily where user_id = uid)),
    'spark_30d', coalesce((select jsonb_agg(jsonb_build_array(d, net_minor) order by d) from (
                   select d, net_minor from analytics.networth_daily where user_id = uid and ref_currency = pr.ref_currency
                   order by d desc limit 30) s), '[]'),
    'alerts', jsonb_build_object(
        'open_count', (select count(*) from core.alerts where user_id = uid and status in ('open', 'awaiting_user', 'escalated', 'in_review')),
        'to_confirm_count', (select count(*) from core.alerts where user_id = uid and status = 'awaiting_user'),
        'top', (select jsonb_build_object('id', a.id, 'kind', a.kind, 'band', a.band, 'score', a.score, 'status', a.status,
                       'reason', a.reasons -> 0, 'created_at', a.created_at)
                from core.alerts a where a.user_id = uid and a.status in ('open', 'awaiting_user', 'escalated', 'in_review')
                order by (a.status = 'awaiting_user') desc, a.score desc nulls last, a.created_at desc limit 1)),
    'budget', core.home_budget(uid),
    'market_strip', coalesce((select jsonb_agg(jsonb_build_object('instrument_id', i.id,
                       'name', case when pr.language = 'en' then coalesce(i.name_en, i.name) else i.name end,
                       'price', q.price, 'change_pct', q.change_pct, 'as_of', q.as_of, 'delayed', true,
                       'freshness', mkt.freshness(i), 'proxy_of', i.proxy_of) order by x.ord)
                     from unnest(array['SPY','XAU','COCOA','BTC','EURXOF']) with ordinality x(id, ord)
                     join mkt.instruments i on i.id = x.id join mkt.quotes_latest q on q.instrument_id = i.id), '[]'),
    'learning', coalesce((select jsonb_build_object('active', l.active, 'days', l.days, 'ops', l.ops_count)
                          from analytics.learning_status l where l.user_id = uid), '{"active": false, "days": 0, "ops": 0}'::jsonb),
    'fx', jsonb_build_object('XOF', 1, 'XAF', 1, 'EUR', 655.957,
                             'USD', case when v_usd is not null then round(655.957 / v_usd, 4) end),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'display_name', a.display_name,
                       'institution', a.institution, 'currency', a.currency,
                       'balance', jsonb_build_object('m', a.balance_minor, 'c', a.currency),
                       'balance_ref', core.conv_minor(a.balance_minor, a.currency, pr.ref_currency)) order by a.created_at, a.id)
                     from (select * from core.accounts where user_id = uid order by created_at, id limit 8) a), '[]'),
    'counts', jsonb_build_object('accounts', (select count(*) from core.accounts where user_id = uid),
                                 'positions', (select count(*) from core.positions_live(uid, pr.ref_currency) where qty > 0)),
    'top_mover', (select jsonb_build_object('instrument_id', i.id,
                     'name', case when pr.language = 'en' then coalesce(i.name_en, i.name) else i.name end,
                     'change_30d_pct', round((p1.c / p0.c - 1) * 100, 2),
                     'spark_30d', (select jsonb_agg(c order by d) from (select d, c from mkt.bars_daily b
                                     where b.instrument_id = i.id order by d desc limit 30) s))
                  from core.positions_live(uid, pr.ref_currency) l
                  join mkt.instruments i on i.id = l.instrument_id
                  cross join lateral (select c from mkt.bars_daily b where b.instrument_id = i.id order by d desc limit 1) p1
                  cross join lateral (select c from mkt.bars_daily b where b.instrument_id = i.id
                                        and b.d <= current_date - 30 order by d desc limit 1) p0
                  where l.qty > 0 and p0.c > 0
                  order by abs(p1.c / p0.c - 1) desc limit 1),
    'top_category', (with m as (select split_part(t.category_id, '.', 1) cat,
                                       sum(core.conv_minor(t.amount_minor, t.currency, pr.ref_currency)) spent
                                from core.transactions t where t.user_id = uid and t.status = 'BOOK' and t.cdt_dbt_ind = 'DBIT'
                                  and t.booking_ts >= v_m0 and t.booking_ts < v_m1 and t.category_id is not null
                                  and split_part(t.category_id, '.', 1) not in ('income', 'savings', 'transfers')
                                group by 1)
                     select jsonb_build_object('category_id', cat, 'spent_ref', spent,
                              'share', round(spent::numeric / nullif((select sum(spent) from m), 0), 4))
                     from m order by spent desc limit 1),
    'uncategorised_count', (select count(*) from core.transactions t where t.user_id = uid and t.category_source = 'none'
                              and t.booking_ts >= v_m0 and t.booking_ts < v_m1));
  return core.envelope(p_etag, v);
end $$;

-- ── apply_mutations: + upsert_budget, delete_budget ──────────────────────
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
        else null end;
      if r is null then
        v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', v_cid, 'status', 'rejected',
                                                               'reason_key', 'mutations.unknown_rpc'));
      elsif r->>'status' = 'conflict' then
        v_out := v_out || jsonb_build_array(jsonb_build_object('client_id', v_cid, 'status', 'conflict',
                                                               'current', r->'current'));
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
revoke all on function core.budget_cat_ok(uuid, text), core.budget_status(uuid, text), core.home_budget(uuid),
  core.check_budgets(uuid), core.tx_check_budgets() from anon, authenticated;
grant execute on function api.get_budgets(text, text), api.upsert_budget(uuid, uuid, text, bigint, text, int),
  api.delete_budget(uuid, uuid), api.get_home(text), api.apply_mutations(jsonb) to authenticated;
