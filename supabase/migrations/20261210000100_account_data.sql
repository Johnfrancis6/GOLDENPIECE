-- B8.8 — account data: export (JSON in private Storage, 24 h) and deletion (API.md §2.10, DATA_MODEL §5).
--
-- • api.export_data(p_user_id)     service role only (Edge `account-export`): the user's own rows as one JSON
--                                  document; security event `export`; 3/hour; demo (anonymous) refused.
-- • api.export_expired(p_hours)    service role only: object names in bucket `exports` older than p_hours
--                                  (the Edge deletes them through the Storage API; SQL may not delete objects).
-- • api.account_delete(p_user_id)  service role only (Edge `account-delete`): audit row, then delete the auth
--                                  user (every core / analytics / ops row cascades); returns the user's export
--                                  object names so the Edge removes the files too. 5/hour.
-- • bucket `exports` (private, JSON, 20 MB) + hourly pg_cron sweep → Edge `account-export` {sweep: true}.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exports', 'exports', false, 20971520, array['application/json'])
on conflict (id) do nothing;

create function api.export_data(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_p core.profiles; v_doc jsonb;
begin
  select * into v_p from core.profiles where user_id = p_user_id;
  if v_p.user_id is null then perform core.api_error('NOT_FOUND', 'account.unknown'); end if;
  if v_p.is_anonymous then perform core.api_error('FORBIDDEN', 'export.demo'); end if;
  if not ops.rate_limit('export:' || p_user_id, 3, 3600) then
    perform core.api_error('RATE_LIMITED', 'rate.limited', 3600);
  end if;

  v_doc := jsonb_build_object(
    'format', 'goldenpiece-export',
    'version', 1,
    'generated_at', now(),
    'user_id', p_user_id,
    'email', (select email from auth.users where id = p_user_id),
    'profile', to_jsonb(v_p) - 'is_anonymous' - 'demo_persona',
    'consents', coalesce((select jsonb_agg(to_jsonb(c) - 'user_id' order by c.at) from core.consents c
                          where c.user_id = p_user_id), '[]'),
    'questionnaire', coalesce((select jsonb_agg(to_jsonb(q) - 'user_id' order by q.section) from core.questionnaire q
                               where q.user_id = p_user_id), '[]'),
    'bank_links', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'adapter', l.adapter,
                              'institution', l.institution, 'scopes', l.scopes, 'status', l.status,
                              'created_at', l.created_at) order by l.created_at)
                            from core.provider_links l where l.user_id = p_user_id), '[]'),
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) - 'user_id') from core.accounts a
                          where a.user_id = p_user_id), '[]'),
    'transactions', coalesce((select jsonb_agg((to_jsonb(t) - 'user_id' - 'provider_entry_id')
                                || coalesce(jsonb_build_object('momo', to_jsonb(m) - 'transaction_id'), '{}')
                                order by t.booking_ts)
                              from core.transactions t left join core.tx_momo m on m.transaction_id = t.id
                              where t.user_id = p_user_id), '[]'),
    'cards', coalesce((select jsonb_agg(to_jsonb(c) - 'user_id') from core.cards c
                       where c.user_id = p_user_id), '[]'),
    'categories', coalesce((select jsonb_agg(to_jsonb(c) - 'user_id') from core.user_categories c
                            where c.user_id = p_user_id), '[]'),
    'category_rules', coalesce((select jsonb_agg(to_jsonb(r) - 'user_id') from core.cat_rules r
                                where r.user_id = p_user_id), '[]'),
    'budgets', coalesce((select jsonb_agg(to_jsonb(b) - 'user_id') from core.budgets b
                         where b.user_id = p_user_id), '[]'),
    'trades', coalesce((select jsonb_agg(to_jsonb(t) - 'user_id' order by t.trade_date) from core.trades t
                        where t.user_id = p_user_id), '[]'),
    'corporate_actions', coalesce((select jsonb_agg(to_jsonb(c) - 'user_id') from core.corporate_actions c
                                   where c.user_id = p_user_id), '[]'),
    'real_estate', coalesce((select jsonb_agg((to_jsonb(r) - 'user_id') || jsonb_build_object('valuations',
                               coalesce((select jsonb_agg(to_jsonb(v) - 'real_estate_id' order by v.valued_on)
                                         from core.real_estate_valuations v where v.real_estate_id = r.id), '[]')))
                             from core.real_estate r where r.user_id = p_user_id), '[]'),
    'debts', coalesce((select jsonb_agg(to_jsonb(d) - 'user_id') from core.debts d
                       where d.user_id = p_user_id), '[]'),
    'alerts', coalesce((select jsonb_agg(to_jsonb(a) - 'user_id' - 'score_id' order by a.created_at)
                        from core.alerts a where a.user_id = p_user_id), '[]'),
    'known_payees', coalesce((select jsonb_agg(to_jsonb(k) - 'user_id') from core.known_payees k
                              where k.user_id = p_user_id), '[]'),
    'security_events', coalesce((select jsonb_agg(to_jsonb(e) - 'user_id' order by e.at)
                                 from core.security_events e where e.user_id = p_user_id), '[]'),
    'devices', coalesce((select jsonb_agg(to_jsonb(d) - 'user_id' - 'push_token' - 'auth_session_id'
                                          order by d.created_at)
                         from core.devices d where d.user_id = p_user_id), '[]')
  );

  insert into core.security_events (user_id, type, source, details)
  values (p_user_id, 'export', 'server', jsonb_build_object('bytes', octet_length(v_doc::text)));
  perform ops.audit(p_user_id, 'user', 'account.export', p_user_id::text, null);
  return v_doc;
end $$;

create function api.export_expired(p_hours int default 24) returns text[]
language sql security definer set search_path = '' as $$
  select coalesce(array_agg(name order by created_at), '{}') from storage.objects
  where bucket_id = 'exports' and created_at < now() - make_interval(hours => greatest(p_hours, 1))
$$;

create function api.account_delete(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_files text[]; v_anon boolean; n int;
begin
  select is_anonymous into v_anon from core.profiles where user_id = p_user_id;
  if v_anon is null then perform core.api_error('NOT_FOUND', 'account.unknown'); end if;
  if not ops.rate_limit('account_delete:' || p_user_id, 5, 3600) then
    perform core.api_error('RATE_LIMITED', 'rate.limited', 3600);
  end if;
  select coalesce(array_agg(name), '{}') into v_files from storage.objects
  where bucket_id = 'exports' and name like p_user_id::text || '/%';
  perform ops.audit(p_user_id, 'user', 'account.delete', p_user_id::text,
                    jsonb_build_object('anonymous', v_anon, 'exports', cardinality(v_files)));
  delete from auth.users where id = p_user_id;
  get diagnostics n = row_count;
  return jsonb_build_object('deleted', n = 1, 'files', to_jsonb(v_files));
end $$;

-- Hourly: expired exports (DATA_MODEL §5 "Exports in Storage: 24 h, hourly"). Needs the Edge URL + cron secret.
create function ops.export_sweep() returns text
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from storage.objects where bucket_id = 'exports'
                 and created_at < now() - interval '24 hours') then
    return 'idle';
  end if;
  v_url := (select value ->> 'url' from ops.app_config where key = 'functions');
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'gp_cron_secret';
  if v_url is null or v_secret is null then return 'not_configured'; end if;
  perform net.http_post(url := v_url || '/account-export', body := jsonb_build_object('sweep', true),
                        headers := jsonb_build_object('Content-Type', 'application/json', 'x-gp-cron', v_secret),
                        timeout_milliseconds := 30000);
  return 'dispatched';
end $$;

select cron.schedule('gp-export-sweep', '23 * * * *', 'select ops.export_sweep()');

revoke all on function api.export_data(uuid), api.export_expired(int), api.account_delete(uuid), ops.export_sweep()
  from public, anon, authenticated;
grant execute on function api.export_data(uuid), api.export_expired(int), api.account_delete(uuid)
  to service_role;
