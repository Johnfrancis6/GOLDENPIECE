-- B8.1 P1 Portefeuille: get_portfolio gains `change_month {abs, pct, from, to}` (hero "sur 1 mois",
-- flows removed) and `series_as_of`; real estate is `stale` after 6 months (design B10 §4, was 1 year).
-- Same body as 20261127000200 otherwise.

create or replace function api.get_portfolio(p_etag text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_ref text; v_lang text; v jsonb; v_pos jsonb; v_re jsonb; v_debts jsonb; v_alloc jsonb;
        v_d1 date; v_d0 date; v_v0 bigint; v_v1 bigint; v_fl bigint; v_change jsonb;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select ref_currency, language into v_ref, v_lang from core.profiles where user_id = uid;
  if v_ref is null then perform core.api_error('NOT_FOUND', 'profile.missing'); end if;

  create temp table if not exists _gp_pf (key text, class text, currency text, country text, value_ref bigint) on commit drop;
  truncate _gp_pf;

  select coalesce(jsonb_agg(jsonb_build_object(
      'instrument_id', p.instrument_id,
      'name', case when v_lang = 'en' then coalesce(i.name_en, i.name) else i.name end,
      'class', i.asset_class, 'currency', p.currency, 'qty', round(p.qty, 10),
      'avg_cost', jsonb_build_object('m', round(p.avg_cost_minor), 'c', p.currency),
      'last_price', p.last_price, 'price_as_of', coalesce(q.as_of, (select max(d) from mkt.bars_daily b where b.instrument_id = p.instrument_id)::timestamptz),
      'freshness', mkt.freshness(i),
      'value', jsonb_build_object('m', p.value_minor, 'c', p.currency, 'r', p.value_ref),
      'value_ref', p.value_ref,
      'unrealised', jsonb_build_object('m', p.value_minor - round(p.cost_minor), 'c', p.currency,
                                       'r', core.conv_minor(p.value_minor - p.cost_minor, p.currency, v_ref)),
      'unrealised_pct', case when p.cost_minor > 0 then round((p.value_minor / p.cost_minor - 1) * 100, 2) end,
      'realised', jsonb_build_object('m', round(p.realised_minor), 'c', p.currency,
                                     'r', core.conv_minor(p.realised_minor, p.currency, v_ref)),
      'proxy_of', i.proxy_of) order by p.value_ref desc nulls last), '[]')
    into v_pos
  from core.positions_live(uid, v_ref) p
  join mkt.instruments i on i.id = p.instrument_id
  left join mkt.quotes_latest q on q.instrument_id = p.instrument_id
  where p.qty > 0 or p.realised_minor <> 0;

  insert into _gp_pf select p.instrument_id, i.asset_class, p.currency, coalesce(i.country, 'INTL'), p.value_ref
    from core.positions_live(uid, v_ref) p join mkt.instruments i on i.id = p.instrument_id where p.qty > 0;

  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'country', r.country, 'currency', r.currency,
           'value', jsonb_build_object('m', v.value_minor, 'c', r.currency, 'r', core.conv_minor(v.value_minor, r.currency, v_ref)),
           'value_ref', core.conv_minor(v.value_minor, r.currency, v_ref), 'valued_on', v.valued_on,
           'stale', v.valued_on < current_date - interval '6 months', 'row_version', r.row_version) order by r.name), '[]')
    into v_re
  from core.real_estate r
  left join lateral (select value_minor, valued_on from core.real_estate_valuations x where x.real_estate_id = r.id
                     order by valued_on desc, created_at desc limit 1) v on true
  where r.user_id = uid;
  insert into _gp_pf select 'RE:' || r.id, 'real_estate', r.currency, coalesce(r.country, 'INTL'),
         core.conv_minor(v.value_minor, r.currency, v_ref)
    from core.real_estate r
    join lateral (select value_minor from core.real_estate_valuations x where x.real_estate_id = r.id
                  order by valued_on desc, created_at desc limit 1) v on true
   where r.user_id = uid;

  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'lender', d.lender, 'currency', d.currency,
           'balance', jsonb_build_object('m', d.balance_minor, 'c', d.currency, 'r', core.conv_minor(d.balance_minor, d.currency, v_ref)),
           'balance_ref', core.conv_minor(d.balance_minor, d.currency, v_ref),
           'principal', jsonb_build_object('m', d.principal_minor, 'c', d.currency),
           'rate_bp', d.annual_rate_bp,
           'monthly_payment', case when d.monthly_payment_minor is not null then
              jsonb_build_object('m', d.monthly_payment_minor, 'c', d.currency) end,
           'start_date', d.start_date, 'end_date', d.end_date, 'row_version', d.row_version) order by d.name), '[]')
    into v_debts
  from core.debts d where d.user_id = uid;

  select jsonb_build_object(
    'class', coalesce((select jsonb_agg(jsonb_build_object('key', k, 'value_ref', s, 'share', round(s::numeric / nullif(t, 0), 4)) order by s desc)
                       from (select class k, sum(value_ref) s, sum(sum(value_ref)) over () t from _gp_pf group by 1) a), '[]'),
    'currency', coalesce((select jsonb_agg(jsonb_build_object('key', k, 'value_ref', s, 'share', round(s::numeric / nullif(t, 0), 4)) order by s desc)
                       from (select currency k, sum(value_ref) s, sum(sum(value_ref)) over () t from _gp_pf group by 1) a), '[]'),
    'country', coalesce((select jsonb_agg(jsonb_build_object('key', k, 'value_ref', s, 'share', round(s::numeric / nullif(t, 0), 4)) order by s desc)
                       from (select country k, sum(value_ref) s, sum(sum(value_ref)) over () t from _gp_pf group by 1) a), '[]'))
    into v_alloc;

  -- P1 month change (B8.1): market + revaluation change of the investments over ~30 days, from the batch
  -- series; buys / sells (flows) removed, real estate added inside the window left out, debts not included.
  select max(d) into v_d1 from analytics.portfolio_daily where user_id = uid;
  select max(d) into v_d0 from analytics.portfolio_daily where user_id = uid and d <= v_d1 - 30;
  if v_d0 is not null then
    select coalesce(sum(value_ref_minor), 0) into v_v0 from analytics.portfolio_daily
     where user_id = uid and d = v_d0 and instrument_id not like 'CASH:%';
    select coalesce(sum(value_ref_minor), 0) into v_v1 from analytics.portfolio_daily x
     where x.user_id = uid and x.d = v_d1 and x.instrument_id not like 'CASH:%'
       and (x.instrument_id not like 'RE:%' or exists (select 1 from analytics.portfolio_daily y
              where y.user_id = uid and y.d = v_d0 and y.instrument_id = x.instrument_id));
    select coalesce(sum(flow_ref_minor), 0) into v_fl from analytics.portfolio_daily
     where user_id = uid and d > v_d0 and d <= v_d1 and instrument_id not like 'CASH:%' and instrument_id not like 'RE:%';
    if v_v0 > 0 then
      v_change := jsonb_build_object('abs', v_v1 - v_v0 - v_fl,
        'pct', round((v_v1 - v_v0 - v_fl)::numeric / v_v0 * 100, 2), 'from', v_d0, 'to', v_d1);
    end if;
  end if;

  v := jsonb_build_object('ref_currency', v_ref, 'change_month', v_change, 'series_as_of', v_d1, 'positions', v_pos, 'real_estate', v_re, 'debts', v_debts,
    'allocation', v_alloc,
    'totals', jsonb_build_object(
      'positions_ref', (select coalesce(sum(value_ref), 0) from _gp_pf where class <> 'real_estate'),
      'real_estate_ref', (select coalesce(sum(value_ref), 0) from _gp_pf where class = 'real_estate'),
      'debts_ref', (select coalesce(sum(core.conv_minor(balance_minor, currency, v_ref)), 0) from core.debts where user_id = uid),
      'investments_ref', (select coalesce(sum(value_ref), 0) from _gp_pf)));
  return core.envelope(p_etag, v);
end $$;
