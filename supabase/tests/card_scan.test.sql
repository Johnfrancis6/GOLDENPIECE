-- B8.9: bank card (O13) — save_card stores only bin6 / last4 / brand, bank from the BIN table,
-- brand from the BIN table, banks of the user's country, one card per user, format checks;
-- set_card_bank (own country or demo bank only), bootstrap.card. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = extensions, public;
grant usage on schema extensions to anon, authenticated;
select plan(14);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at) values
 ('00000000-0000-4000-b890-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b89a@test.invalid', '{"country":"SN"}', false, now(), now());
update core.profiles set country = 'SN' where user_id = '00000000-0000-4000-b890-00000000000a';

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-b890-00000000000a","role":"authenticated"}';
select is(api.save_card('400901', '1111', 'visa', 'ocr') -> 'bank' ->> 'id', 'banque_baobab', 'known BIN → its bank');
select is(api.save_card('510901', '4444', 'other', 'manual') ->> 'brand', 'mastercard', 'brand from the BIN table wins');
select is((select count(*)::int from core.cards where user_id = '00000000-0000-4000-b890-00000000000a'), 1, 'one card per user (upsert)');
select is((select source from core.cards), 'manual', 'source stored');
select is(api.save_card('411111', '1111', 'visa', 'ocr') -> 'bank', 'null'::jsonb, 'unknown BIN → bank null');
select ok((select bank_id is null from core.cards), 'unknown BIN → no bank stored');
select is(jsonb_path_query_array(api.save_card('411111', '1111', 'visa', 'ocr') -> 'banks_for_country', '$[*].id'),
          '["banque_baobab", "banque_fleuve"]'::jsonb, 'banks of the user''s country (SN)');
select throws_ok($$select api.save_card('4111111', '1111', 'visa', 'ocr')$$, 'PGRST', null, 'bin6 must be 6 digits');
select throws_ok($$select api.save_card('411111', '11a1', 'visa', 'ocr')$$, 'PGRST', null, 'last4 must be 4 digits');
select throws_ok($$select api.save_card('411111', '1111', 'diners', 'ocr')$$, 'PGRST', null, 'brand checked');
select throws_ok($$select api.set_card_bank('banque_lagune')$$, 'PGRST', null, 'bank of another country refused');
select is(api.set_card_bank('banque_fleuve') -> 'bank' ->> 'name', 'Banque du Fleuve', 'pick a bank of the country');
select is(api.set_card_bank('bank_demo') ->> 'ok', 'true', '"Autre banque" → demo bank');
select is(api.bootstrap() -> 'data' -> 'card' ->> 'last4', '1111', 'bootstrap shows the card');
select * from finish();
rollback;
