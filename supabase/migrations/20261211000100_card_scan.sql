-- B8.9: bank card (O13, ARCHITECTURE §6.4). The app sends only bin6, last4, brand
-- (never the full number, expiry, name or CVV).
--  * api.save_card(p_bin6, p_last4, p_brand, p_source) → {bank{id,name}|null, banks_for_country[{id,name}]}
--    one card per user (upsert); bank from ref.card_bins; brand from the BIN table when known;
--    20/hour.
--  * api.set_card_bank(p_bank_id) → {ok, bank{id,name}}: "Banque non reconnue" → pick from the
--    fictitious banks of the user's country, or the demo bank ("Autre banque").

create function api.save_card(p_bin6 text, p_last4 text, p_brand text, p_source text default 'ocr')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_bank text; v_brand text; v_country char(2);
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  if p_bin6 is null or p_bin6 !~ '^[0-9]{6}$' or p_last4 is null or p_last4 !~ '^[0-9]{4}$' then
    perform core.api_error('INVALID', 'card.format');
  end if;
  if p_brand is null or p_brand not in ('visa', 'mastercard', 'amex', 'other') then
    perform core.api_error('INVALID', 'card.brand');
  end if;
  if p_source is null or p_source not in ('ocr', 'manual') then perform core.api_error('INVALID', 'card.source'); end if;
  if not ops.rate_limit('save_card:' || uid, 20, 3600) then
    perform core.api_error('RATE_LIMITED', 'rate_limited', 3600);
  end if;
  select bank_id, brand into v_bank, v_brand from ref.card_bins where bin6 = p_bin6;
  insert into core.cards (user_id, bin6, last4, brand, bank_id, source)
  values (uid, p_bin6, p_last4, coalesce(v_brand, p_brand), v_bank, p_source)
  on conflict (user_id) do update set bin6 = excluded.bin6, last4 = excluded.last4, brand = excluded.brand,
    bank_id = excluded.bank_id, source = excluded.source, created_at = now();
  select country into v_country from core.profiles where user_id = uid;
  return jsonb_build_object(
    'bank', (select jsonb_build_object('id', b.id, 'name', b.name) from ref.banks b where b.id = v_bank),
    'brand', coalesce(v_brand, p_brand),
    'banks_for_country', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name)
                                   from ref.banks b where b.country = v_country and b.is_fictitious), '[]'::jsonb));
end $$;

create function api.set_card_bank(p_bank_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_country char(2); b ref.banks;
begin
  if uid is null then perform core.api_error('FORBIDDEN', 'auth.required'); end if;
  if not exists (select 1 from core.cards where user_id = uid) then perform core.api_error('NOT_FOUND', 'card.none'); end if;
  select country into v_country from core.profiles where user_id = uid;
  select * into b from ref.banks where id = p_bank_id and is_fictitious
    and (country = v_country or id = 'bank_demo');
  if b.id is null then perform core.api_error('INVALID', 'card.bank'); end if;
  update core.cards set bank_id = b.id where user_id = uid;
  return jsonb_build_object('ok', true, 'bank', jsonb_build_object('id', b.id, 'name', b.name));
end $$;

revoke all on function api.save_card(text, text, text, text), api.set_card_bank(text) from public, anon;
grant execute on function api.save_card(text, text, text, text), api.set_card_bank(text) to authenticated;
