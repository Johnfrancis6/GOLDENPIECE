#!/usr/bin/env python3
"""BUILD_PLAN B8 "event → push ≤ 5 s p95 over 50 injected events" (B8.6), on goldenpiece-dev.

  scripts/push_latency.py [n]      (default 50)

A throwaway account (`b86-latency@test.invalid`, not demo) with one device whose push token is
a well-formed but unknown Expo token. Each event is its own transaction: one 40-70 alert insert
→ trigger → `ops.notify` → pg_net → Edge `notify` → Expo push service → `api.notify_done`.
The token is re-set before every event (Expo answers DeviceNotRegistered, so `notify` drops it).
Latency = `push_log.sent_at − push_log.created_at` (queued → Expo answered). Everything the run
created is deleted at the end. No real person, no real phone.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sb_api import query  # noqa: E402

U = "00000000-0000-4000-b86f-000000000001"
DEV = "00000000-0000-4000-b86f-0000000000e1"
ACC = "00000000-0000-4000-b86f-0000000000a1"
TOKEN = "ExponentPushToken[b86LatencyProbe0000000]"


def setup() -> None:
    cleanup()
    query(f"""
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, is_anonymous, created_at, updated_at)
values ('{U}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b86-latency@test.invalid',
        '{{}}', false, now(), now());
insert into core.devices (id, user_id, platform, app_version, security_level, unlock_method, push_token, push_enabled)
values ('{DEV}', '{U}', 'android', '0.1.0', 'strong', 'biometric_strong', '{TOKEN}', true);
insert into core.accounts (id, user_id, kind, provider_account_id, display_name, institution, currency, balance_minor, balance_at)
values ('{ACC}', '{U}', 'bank', 'x', 'Compte courant', 'banque_baobab', 'XOF', 500000, now());
""")


def event(i: int) -> None:
    query(f"""
update core.devices set push_token = '{TOKEN}', push_enabled = true where id = '{DEV}';
with t as (
  insert into core.transactions (user_id, account_id, provider_entry_id, status, cdt_dbt_ind, amount_minor, currency,
                                 booking_ts, value_date, cp_name, cp_key, category_id, category_source)
  values ('{U}', '{ACC}', 'b86-lat-{i}', 'BOOK', 'DBIT', 180000, 'XOF', now(), current_date, 'Awa Kone', 'n:awa kone',
          'transfers.family', 'keyword') returning id)
insert into core.alerts (user_id, kind, transaction_id, score, band, status, reasons, bank_id)
select '{U}', 'anomaly', t.id, 55, 'ask', 'awaiting_user', '[{{"code":"NEW_PAYEE","params":{{}},"weight":25}}]', 'banque_baobab'
from t;
""")


def result():
    return query(f"""
select count(*) n,
  count(*) filter (where status not in ('queued')) done,
  round((percentile_cont(0.5) within group (order by extract(epoch from sent_at - created_at)) filter (where status <> 'queued') * 1000)::numeric) p50_ms,
  round((percentile_cont(0.95) within group (order by extract(epoch from sent_at - created_at)) filter (where status <> 'queued') * 1000)::numeric) p95_ms,
  round((max(extract(epoch from sent_at - created_at)) filter (where status <> 'queued') * 1000)::numeric) max_ms,
  (select jsonb_object_agg(st, c) from (select coalesce(status, '?') st, count(*) c from ops.push_log
     where user_id = '{U}' and type = 'confirm' group by 1) s) statuses,
  (select jsonb_agg(distinct detail -> 'errors') from ops.push_log where user_id = '{U}') errors
from ops.push_log where user_id = '{U}' and type = 'confirm'""")[0]


def cleanup() -> None:
    query(f"""
delete from ops.push_log where user_id = '{U}';
delete from auth.users where id = '{U}';""")


def main() -> None:
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 50
    setup()
    try:
        for i in range(n):
            event(i)
            time.sleep(0.3)
        for _ in range(30):
            r = result()
            if r["done"] >= n:
                break
            time.sleep(2)
        print(json.dumps(result(), indent=1))
    finally:
        cleanup()


if __name__ == "__main__":
    main()
