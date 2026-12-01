-- B7.4: server side of B7.2 (categories, rules, transaction detail) and
-- B7.3 (spending month, flows). API.md §2.3, §2.6, §2.11; definitions as in
-- app/src/lib/spending.ts (the app computes the same numbers offline).
--
-- Category ids everywhere: a ref.categories id ('food.groceries') or
-- 'u:<uuid>' for a user category. Mutations also accept a bare uuid.

-- ── user categories: top-level ones and sub-categories of them ────────────
alter table core.user_categories drop constraint if exists user_categories_parent_id_fkey;
alter table core.user_categories alter column parent_id drop not null;

-- 'u:<uuid>' for a bare uuid, else the id unchanged.
create function core.cat_id(p text) returns text
language sql immutable parallel safe as $$
  select case when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then 'u:' || pg_catalog.lower(p)
              else p end
$$;
alter function core.cat_id(text) reset all;

-- Parent: null (top level), a ref category, or a top-level user category of the same user.
create function core.check_parent_category() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.parent_id is null then return new; end if;
  if new.parent_id like 'u:%' then
    if new.parent_id = 'u:' || new.id::text or not exists (
         select 1 from core.user_categories p
         where 'u:' || p.id::text = new.parent_id and p.user_id = new.user_id and p.parent_id is null) then
      raise exception 'bad parent category %', new.parent_id using errcode = '23503';
    end if;
  elsif not exists (select 1 from ref.categories c where c.id = new.parent_id) then
    raise exception 'unknown parent category %', new.parent_id using errcode = '23503';
  end if;
  return new;
end $$;
create trigger check_parent before insert or update of parent_id on core.user_categories
  for each row execute function core.check_parent_category();

-- Top-level category of an id (itself for a root); null when unknown.
create function core.cat_root(p_user uuid, p_id text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare cur text := p_id; par text; i int := 0;
begin
  while cur is not null and i < 4 loop
    if cur like 'u:%' then
      select uc.parent_id into par from core.user_categories uc where 'u:' || uc.id::text = cur and uc.user_id = p_user;
      if not found then return null; end if;
    else
      select c.parent_id into par from ref.categories c where c.id = cur;
      if not found then return null; end if;
    end if;
    if par is null then return cur; end if;
    cur := par; i := i + 1;
  end loop;
  return cur;
end $$;

-- "Same label" (B22 §5, app similarKey): payee, else label, folded, spaces collapsed.
create function core.similar_key(p_cp_name text, p_remittance text, p_sub text) returns text
language sql immutable parallel safe as $$
  select pg_catalog.btrim(pg_catalog.regexp_replace(core.norm_text(
           coalesce(nullif(p_cp_name, ''), nullif(p_remittance, ''), p_sub)), '\s+', ' ', 'g'))
$$;

-- ── matching: patterns are stored as typed (the app writes capitals) ──────
create or replace function core.rule_matches(p_field text, p_type text, p_pattern text,
                                             p_cp_key text, p_text text, p_mcc text, p_op text)
returns boolean language sql immutable parallel safe as $$
  select coalesce(case p_field
    when 'cp_key' then case p_type when 'equals' then p_cp_key = p_pattern
                                   when 'contains' then pg_catalog.strpos(p_cp_key, p_pattern) > 0
                                   else p_cp_key ~ p_pattern end
    when 'remittance' then case p_type when 'equals' then p_text = core.norm_text(p_pattern)
                                       when 'contains' then pg_catalog.strpos(p_text, core.norm_text(p_pattern)) > 0
                                       else p_text ~ p_pattern end
    when 'merchant_code' then p_mcc = p_pattern
    when 'op_type' then p_op = p_pattern
  end, false)
$$;
alter function core.rule_matches(text, text, text, text, text, text, text) reset all;

-- User rules: longest pattern first (as the app's pickRule), then priority, id.
create or replace function core.match_categories(p_user uuid, p_rows jsonb)
returns table (id text, category_id text, is_user boolean)
language sql stable set search_path = '' as $$
  select distinct on (f.id) f.id, r.category_id, r.user_id is not null
  from jsonb_to_recordset(p_rows) as f(id text, cp_key text, text text, mcc text, op text)
  join core.cat_rules r on (r.user_id = p_user or r.user_id is null)
   and core.rule_matches(r.match_field, r.match_type, r.pattern, f.cp_key, f.text, f.mcc, f.op)
  order by f.id, (r.user_id is null), case when r.user_id is not null then -length(r.pattern) else 0 end,
           r.priority, r.id
$$;

-- ── get_transaction (A3) ──────────────────────────────────────────────────
create function api.get_transaction(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); t core.transactions; m core.tx_momo; v_ref text; s core.scores;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select * into t from core.transactions where id = p_id and user_id = uid;
  if not found then perform core.api_error('NOT_FOUND', 'tx.not_found'); end if;
  select * into m from core.tx_momo where transaction_id = t.id;
  select * into s from core.scores where transaction_id = t.id order by computed_at desc limit 1;
  select ref_currency into v_ref from core.profiles where user_id = uid;
  return jsonb_build_object(
    'id', t.id, 'account_id', t.account_id, 'status', t.status, 'cdt_dbt_ind', t.cdt_dbt_ind,
    'amount', jsonb_build_object('m', t.amount_minor, 'c', t.currency),
    'amount_ref', core.conv_minor(t.amount_minor, t.currency, v_ref),
    'booking_ts', t.booking_ts, 'value_date', t.value_date, 'label', t.remittance_info,
    'counterparty', jsonb_build_object('name', t.cp_name,
       'iban_masked', case when t.cp_iban is not null then left(t.cp_iban, 4) || ' •••• ' || right(t.cp_iban, 4) end,
       'msisdn_masked', case when t.cp_msisdn is not null and length(t.cp_msisdn) > 6
                             then left(t.cp_msisdn, 4) || ' ••• •• ' || right(t.cp_msisdn, 2) end,
       'bic', t.cp_bic),
    'references', jsonb_build_object('end_to_end_id', t.end_to_end_id, 'tx_id', t.tx_id, 'operator_ref', m.operator_ref),
    'type_label_key', case when m.op_type is not null then 'op.' || m.op_type end,
    'charges', case when coalesce(t.charges_minor, 0) > 0
                    then jsonb_build_object('m', t.charges_minor, 'c', coalesce(t.charges_currency, t.currency)) end,
    'momo', case when m.transaction_id is not null then jsonb_build_object('op_type', m.op_type, 'agent_id', m.agent_id,
               'balance_after', case when m.balance_after_minor is not null
                                     then jsonb_build_object('m', m.balance_after_minor, 'c', t.currency) end) end,
    'category', jsonb_build_object('id', t.category_id, 'source', t.category_source),
    'score', case when s.id is not null then jsonb_build_object('total', s.total, 'band', s.band, 'reasons', s.reasons) end,
    'alert_id', (select a.id from core.alerts a where a.transaction_id = t.id order by a.created_at desc limit 1),
    'similar_count', (select count(*) from core.transactions o
                      where o.user_id = uid and o.id <> t.id and o.status <> 'RJCT'
                        and o.category_id is distinct from t.category_id
                        and core.similar_key(o.cp_name, o.remittance_info, o.btc_subfamily)
                            = core.similar_key(t.cp_name, t.remittance_info, t.btc_subfamily)),
    'row_version', t.row_version);
end $$;

-- ── get_categories (B22) ──────────────────────────────────────────────────
create function api.get_categories(p_etag text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_lang text; v jsonb;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select language into v_lang from core.profiles where user_id = uid;
  v := jsonb_build_object(
    'tree', coalesce((select jsonb_agg(x order by x->>'is_user', x->>'id') from (
        select jsonb_build_object('id', c.id, 'parent_id', c.parent_id,
                 'name', case when v_lang = 'en' then c.name_en else c.name_fr end,
                 'icon', c.icon, 'is_user', false, 'hidden', false) x
        from ref.categories c
        union all
        select jsonb_build_object('id', 'u:' || u.id::text, 'parent_id', u.parent_id, 'name', u.name,
                 'icon', u.icon, 'is_user', true, 'hidden', u.hidden)
        from core.user_categories u where u.user_id = uid) t), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'field', r.match_field, 'type', r.match_type,
                 'pattern', r.pattern, 'category_id', r.category_id, 'source', r.source) order by r.updated_at, r.id)
               from core.cat_rules r where r.user_id = uid), '[]'::jsonb));
  return core.envelope(p_etag, v);
end $$;

-- Category usable by this user: a ref id, or one of the user's visible user categories.
create function core.cat_ok(p_user uuid, p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_id like 'u:%'
    then exists (select 1 from core.user_categories u where 'u:' || u.id::text = p_id and u.user_id = p_user and not u.hidden)
    else exists (select 1 from ref.categories c where c.id = p_id) end
$$;

-- ── set_category (A4) ─────────────────────────────────────────────────────
create function api.set_category(p_client_id uuid, p_tx_id uuid, p_category_id text, p_base_version int default null,
                                 p_similar_ids uuid[] default '{}', p_create_rule boolean default false,
                                 p_rule jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_res jsonb; t core.transactions; v_cat text := core.cat_id(p_category_id);
        v_key text; v_n int := 0; v_rule uuid; v_pat text;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select result into v_res from ops.idempotency where client_id = p_client_id and user_id = uid;
  if found then return v_res; end if;
  if v_cat is null or not core.cat_ok(uid, v_cat) then perform core.api_error('INVALID', 'category.unknown'); end if;
  if coalesce(array_length(p_similar_ids, 1), 0) > 500 then perform core.api_error('INVALID', 'category.too_many'); end if;
  select * into t from core.transactions where id = p_tx_id and user_id = uid for update;
  if not found then perform core.api_error('NOT_FOUND', 'tx.not_found'); end if;
  if p_base_version is not null and t.row_version <> p_base_version then
    v_res := jsonb_build_object('status', 'conflict', 'current', jsonb_build_object('id', t.id,
               'category_id', t.category_id, 'category_source', t.category_source, 'row_version', t.row_version));
  else
    update core.transactions set category_id = v_cat, category_source = 'user', category_version = category_version + 1
     where id = t.id returning * into t;
    v_n := 1;
    if coalesce(array_length(p_similar_ids, 1), 0) > 0 then
      v_key := core.similar_key(t.cp_name, t.remittance_info, t.btc_subfamily);
      update core.transactions o set category_id = v_cat, category_source = 'user', category_version = o.category_version + 1
       where o.user_id = uid and o.id = any(p_similar_ids) and o.id <> t.id and o.status <> 'RJCT'
         and core.similar_key(o.cp_name, o.remittance_info, o.btc_subfamily) = v_key
         and o.category_id is distinct from v_cat;
      get diagnostics v_n = row_count;
      v_n := v_n + 1;
    end if;
    if p_create_rule and p_rule is not null then
      v_rule := (p_rule->>'id')::uuid;
      v_pat := pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_rule->>'pattern', ''), '\s+', ' ', 'g'));
      if v_rule is null or length(v_pat) not between 1 and 80
         or coalesce(p_rule->>'field', 'remittance') not in ('remittance', 'cp_key')
         or coalesce(p_rule->>'type', 'contains') not in ('contains', 'equals') then
        perform core.api_error('INVALID', 'rule.invalid');
      end if;
      insert into core.cat_rules (id, user_id, match_field, match_type, pattern, category_id, priority, source, created_from_tx)
      values (v_rule, uid, coalesce(p_rule->>'field', 'remittance'), coalesce(p_rule->>'type', 'contains'), v_pat, v_cat,
              100, 'user', t.id)
      on conflict (id) do nothing;
    end if;
    v_res := jsonb_build_object('status', 'applied', 'updated_count', v_n, 'rule_id', v_rule, 'row_version', t.row_version);
  end if;
  insert into ops.idempotency (client_id, user_id, rpc, result) values (p_client_id, uid, 'set_category', v_res);
  return v_res;
end $$;

-- ── rules (B22 §4) ────────────────────────────────────────────────────────
create function api.upsert_rule(p_client_id uuid, p_id uuid, p_field text, p_type text, p_pattern text,
                                p_category_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_res jsonb; v_cat text := core.cat_id(p_category_id); r core.cat_rules;
        v_pat text := pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_pattern, ''), '\s+', ' ', 'g'));
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select result into v_res from ops.idempotency where client_id = p_client_id and user_id = uid;
  if found then return v_res; end if;
  if p_id is null or length(v_pat) not between 1 and 80 or coalesce(p_field, 'remittance') not in ('remittance', 'cp_key')
     or coalesce(p_type, 'contains') not in ('contains', 'equals') then
    perform core.api_error('INVALID', 'rule.invalid');
  end if;
  if v_cat is null or not core.cat_ok(uid, v_cat) then perform core.api_error('INVALID', 'category.unknown'); end if;
  select * into r from core.cat_rules where id = p_id for update;
  if found and r.user_id is distinct from uid then perform core.api_error('NOT_FOUND', 'rule.not_found'); end if;
  if found then
    update core.cat_rules set match_field = coalesce(p_field, 'remittance'), match_type = coalesce(p_type, 'contains'),
      pattern = v_pat, category_id = v_cat, source = 'user' where id = p_id returning * into r;
  else
    insert into core.cat_rules (id, user_id, match_field, match_type, pattern, category_id, priority, source)
    values (p_id, uid, coalesce(p_field, 'remittance'), coalesce(p_type, 'contains'), v_pat, v_cat, 100, 'user')
    returning * into r;
  end if;
  v_res := jsonb_build_object('status', 'applied', 'id', r.id, 'row_version', r.row_version);
  insert into ops.idempotency (client_id, user_id, rpc, result) values (p_client_id, uid, 'upsert_rule', v_res);
  return v_res;
end $$;

create function api.delete_rule(p_client_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_res jsonb; v_n int;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select result into v_res from ops.idempotency where client_id = p_client_id and user_id = uid;
  if found then return v_res; end if;
  delete from core.cat_rules where id = p_id and user_id = uid;
  get diagnostics v_n = row_count;
  v_res := jsonb_build_object('status', 'applied', 'deleted', v_n);
  insert into ops.idempotency (client_id, user_id, rpc, result) values (p_client_id, uid, 'delete_rule', v_res);
  return v_res;
end $$;

-- ── user categories (B22 §3) ──────────────────────────────────────────────
create function api.upsert_category(p_client_id uuid, p_id text, p_parent_id text, p_name text, p_badge text default null,
                                    p_hidden boolean default false, p_move_to text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_res jsonb; v_id uuid; v_cid text; v_par text := core.cat_id(p_parent_id);
        v_to text := core.cat_id(p_move_to); c core.user_categories; v_fam text[]; v_moved int := 0;
        v_name text := pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  select result into v_res from ops.idempotency where client_id = p_client_id and user_id = uid;
  if found then return v_res; end if;
  begin
    v_id := substr(core.cat_id(p_id), 3)::uuid;
  exception when others then v_id := null; end;
  if v_id is null or length(v_name) not between 1 and 40
     or (p_badge is not null and p_badge not in ('Courses','Transport','Restaurant','Logement','Factures','Santé',
                                                 'Éducation','Loisirs','Revenus','Épargne','Transferts','Autres')) then
    perform core.api_error('INVALID', 'category.invalid');
  end if;
  v_cid := 'u:' || v_id::text;
  select * into c from core.user_categories where id = v_id for update;
  if found and c.user_id <> uid then perform core.api_error('NOT_FOUND', 'category.not_found'); end if;
  if found then
    update core.user_categories set parent_id = v_par, name = v_name, icon = coalesce(p_badge, icon),
      hidden = coalesce(p_hidden, false) where id = v_id returning * into c;
  else
    insert into core.user_categories (id, user_id, parent_id, name, icon, hidden)
    values (v_id, uid, v_par, v_name, p_badge, coalesce(p_hidden, false)) returning * into c;
  end if;
  if c.hidden then
    -- hide the sub-categories too; their operations and rules go to move_to (else the parent, else "other")
    v_fam := array[v_cid] || coalesce((select array_agg('u:' || u.id::text) from core.user_categories u
                                        where u.user_id = uid and u.parent_id = v_cid), '{}');
    update core.user_categories set hidden = true where user_id = uid and 'u:' || id::text = any(v_fam) and not hidden;
    v_to := coalesce(v_to, c.parent_id, 'other');
    if v_to = any(v_fam) or not core.cat_ok(uid, v_to) then perform core.api_error('INVALID', 'category.unknown'); end if;
    update core.transactions set category_id = v_to, category_source = 'user', category_version = category_version + 1
     where user_id = uid and category_id = any(v_fam);
    get diagnostics v_moved = row_count;
    update core.cat_rules set category_id = v_to where user_id = uid and category_id = any(v_fam);
    delete from core.budgets where user_id = uid and category_id = any(v_fam);
  end if;
  v_res := jsonb_build_object('status', 'applied', 'id', v_cid, 'row_version', c.row_version, 'moved', v_moved);
  insert into ops.idempotency (client_id, user_id, rpc, result) values (p_client_id, uid, 'upsert_category', v_res);
  return v_res;
end $$;

-- ── spending (S5, API.md §2.6 definitions) ────────────────────────────────
-- Local month bounds of 'YYYY-MM' in the user's zone.
create function core.month_bounds(p_month text, p_tz text, out m_from timestamptz, out m_to timestamptz)
language sql stable set search_path = '' as $$
  select (to_date(p_month || '-01', 'YYYY-MM-DD')::timestamp at time zone p_tz),
         ((to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month')::timestamp at time zone p_tz)
$$;

create function core.spending_data(p_user uuid, p_month text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_tz text; v_ref text; v_month text; f timestamptz; t timestamptz; pf timestamptz; pt timestamptz;
        v_cut timestamptz; v_closed boolean; v jsonb;
begin
  select timezone, ref_currency into v_tz, v_ref from core.profiles where user_id = p_user;
  v_month := coalesce(p_month, to_char(now() at time zone v_tz, 'YYYY-MM'));
  if v_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then perform core.api_error('INVALID', 'spending.bad_month'); end if;
  select m_from, m_to into f, t from core.month_bounds(v_month, v_tz);
  select m_from, m_to into pf, pt
    from core.month_bounds(to_char(to_date(v_month || '-01', 'YYYY-MM-DD') - interval '1 month', 'YYYY-MM'), v_tz);
  v_closed := now() >= t;
  v_cut := case when v_closed then pt else least(pf + (now() - f), pt) end;

  with rows_ as (
    select x.category_id, x.cdt_dbt_ind as dir, x.booking_ts,
           abs(coalesce(core.conv_minor(x.amount_minor, x.currency, v_ref), x.amount_minor)) as amt
    from core.transactions x
    where x.user_id = p_user and x.status <> 'RJCT' and x.booking_ts >= pf and x.booking_ts < t
  ), agg as (
    select category_id, dir,
           count(*) filter (where booking_ts >= f) n_cur, coalesce(sum(amt) filter (where booking_ts >= f), 0) a_cur,
           count(*) filter (where booking_ts < pt) n_prev, coalesce(sum(amt) filter (where booking_ts < pt), 0) a_prev,
           count(*) filter (where booking_ts < v_cut) n_pd, coalesce(sum(amt) filter (where booking_ts < v_cut), 0) a_pd
    from rows_ group by category_id, dir
  ), cats as (
    select a.*, core.cat_root(p_user, a.category_id) as root,
           coalesce((select c.is_fixed_charge from ref.categories c where c.id = a.category_id), false) as fixed
    from agg a
  ), k as (
    select *, (dir = 'DBIT' and (category_id is null or (category_id not in ('savings', 'transfers.internal')
                 and coalesce(root, '') not in ('savings', 'transfers.internal')))) as is_out,
              (dir = 'CRDT' and root = 'income') as is_in
    from cats
  ), tot as (
    select sum(n_cur) ops, sum(n_prev) ops_prev, sum(n_pd) ops_pd,
           coalesce(sum(a_cur) filter (where is_out), 0) spent,
           coalesce(sum(a_prev) filter (where is_out), 0) prev_spent,
           coalesce(sum(a_pd) filter (where is_out), 0) pd_spent,
           coalesce(sum(a_cur) filter (where is_in), 0) income,
           coalesce(sum(a_cur) filter (where is_out and fixed), 0) fixed,
           coalesce(sum(n_cur) filter (where is_out and category_id is null), 0) uncat
    from k
  ), byroot as (
    select coalesce(root, 'other') id, sum(a_cur) spent, sum(a_prev) prev
    from k where is_out and category_id is not null group by coalesce(root, 'other')
  ), src as (
    select category_id id, sum(a_cur) amount from k where is_in group by category_id having sum(a_cur) > 0
  )
  select jsonb_build_object(
    'month', v_month, 'closed', v_closed, 'ref_currency', v_ref,
    'ops', coalesce(tot.ops, 0), 'spent', tot.spent, 'income', tot.income, 'fixed', tot.fixed,
    'prev_spent', case when coalesce(tot.ops_prev, 0) > 0 then tot.prev_spent end,
    'uncategorised_count', tot.uncat,
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('category_id', b.id, 'spent', b.spent,
                       'prev_month', b.prev,
                       'change_pct', case when coalesce(tot.ops_prev, 0) > 0 and b.prev > 0
                                          then round((b.spent - b.prev) * 100.0 / b.prev, 4) end)
                     order by b.spent desc, b.id) from byroot b where b.spent > 0), '[]'::jsonb),
    'income_sources', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'amount', s.amount)
                         order by s.amount desc, s.id) from src s), '[]'::jsonb),
    'indicators', jsonb_build_object(
       'savings_rate', case when tot.income > 0 then round((tot.income - tot.spent) * 100.0 / tot.income, 4) end,
       'reste_a_vivre', case when tot.income > 0 then tot.income - tot.fixed end,
       'fixed_share', case when tot.income > 0 then round(tot.fixed * 100.0 / tot.income, 4) end,
       'mom_change', case when coalesce(tot.ops_pd, 0) > 0 and tot.pd_spent > 0
                          then round((tot.spent - tot.pd_spent) * 100.0 / tot.pd_spent, 4) end))
  into v from tot;
  return v;
end $$;

create function api.get_spending(p_month text default null, p_etag text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  return core.envelope(p_etag, core.spending_data(uid, p_month));
end $$;

-- G5: one hub; sources = income sub-categories (≤ 6, rest '__otherIncome') [+ '__fromSavings' on overspend];
-- uses = top 6 categories ("other" excluded) + '__others' (rest, "other", uncategorised) + '__savings'.
create function api.get_flows(p_month text default null, p_etag text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); s jsonb; v_inc bigint; v_spent bigint; v_saved bigint; v_rest bigint;
        v_nodes jsonb := '[]'; v_links jsonb := '[]'; r record; i int := 0; v_n int; v_other bigint := 0;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  s := core.spending_data(uid, p_month);
  v_inc := (s->>'income')::bigint; v_spent := (s->>'spent')::bigint; v_saved := v_inc - v_spent;
  v_nodes := jsonb_build_array(jsonb_build_object('id', 'hub', 'kind', 'hub', 'label_key', 'flows.hub'));
  v_n := jsonb_array_length(s->'income_sources');
  for r in select value x, ord from jsonb_array_elements(s->'income_sources') with ordinality e(value, ord) loop
    if v_n > 6 and r.ord >= 6 then v_other := v_other + (r.x->>'amount')::bigint; continue; end if;
    v_nodes := v_nodes || jsonb_build_array(jsonb_build_object('id', r.x->>'id', 'kind', 'income'));
    v_links := v_links || jsonb_build_array(jsonb_build_object('source', r.x->>'id', 'target', 'hub', 'value', (r.x->>'amount')::bigint));
  end loop;
  if v_other > 0 then
    v_nodes := v_nodes || jsonb_build_array(jsonb_build_object('id', '__otherIncome', 'kind', 'income', 'label_key', 'flows.other_income'));
    v_links := v_links || jsonb_build_array(jsonb_build_object('source', '__otherIncome', 'target', 'hub', 'value', v_other));
  end if;
  if v_saved < 0 then
    v_nodes := v_nodes || jsonb_build_array(jsonb_build_object('id', '__fromSavings', 'kind', 'savings', 'label_key', 'flows.from_savings'));
    v_links := v_links || jsonb_build_array(jsonb_build_object('source', '__fromSavings', 'target', 'hub', 'value', -v_saved));
  end if;
  v_rest := v_spent;
  for r in select value x from jsonb_array_elements(s->'by_category') where value->>'category_id' <> 'other' loop
    exit when i >= 6;
    i := i + 1;
    v_rest := v_rest - (r.x->>'spent')::bigint;
    v_nodes := v_nodes || jsonb_build_array(jsonb_build_object('id', r.x->>'category_id', 'kind', 'category'));
    v_links := v_links || jsonb_build_array(jsonb_build_object('source', 'hub', 'target', r.x->>'category_id', 'value', (r.x->>'spent')::bigint));
  end loop;
  if v_rest > 0 then
    v_nodes := v_nodes || jsonb_build_array(jsonb_build_object('id', '__others', 'kind', 'others', 'label_key', 'flows.others'));
    v_links := v_links || jsonb_build_array(jsonb_build_object('source', 'hub', 'target', '__others', 'value', v_rest));
  end if;
  if v_saved > 0 then
    v_nodes := v_nodes || jsonb_build_array(jsonb_build_object('id', '__savings', 'kind', 'savings', 'label_key', 'flows.savings'));
    v_links := v_links || jsonb_build_array(jsonb_build_object('source', 'hub', 'target', '__savings', 'value', v_saved));
  end if;
  return core.envelope(p_etag, jsonb_build_object('month', s->'month', 'income', v_inc, 'spent', v_spent,
           'overspend', greatest(0, -v_saved), 'nodes', v_nodes, 'links', v_links));
end $$;

-- ── apply_mutations: + set_category, upsert_rule, delete_rule, upsert_category ──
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
revoke all on function core.cat_root(uuid, text), core.cat_ok(uuid, text), core.spending_data(uuid, text),
  core.check_parent_category() from anon, authenticated;
grant execute on function api.get_transaction(uuid), api.get_categories(text),
  api.set_category(uuid, uuid, text, int, uuid[], boolean, jsonb), api.upsert_rule(uuid, uuid, text, text, text, text),
  api.delete_rule(uuid, uuid), api.upsert_category(uuid, text, text, text, text, boolean, text),
  api.get_spending(text, text), api.get_flows(text, text), api.apply_mutations(jsonb) to authenticated;
