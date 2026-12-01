# API contracts and event flows — GOLDENPIECE prototype (Session 2)

Companion of [ARCHITECTURE.md](ARCHITECTURE.md) and
[DATA_MODEL.md](DATA_MODEL.md). Screens refer to
[TECH_ANALYSIS.md](TECH_ANALYSIS.md) §1-§2. JSON Schemas of every
payload will live in `shared/schemas/` (source of the TS and Python
types, written in build session B1).

---

## 1. Common rules

| Rule | Spec |
|---|---|
| Transport | HTTPS; PostgREST `POST /rest/v1/rpc/<name>` (schema `api`) or Edge Function `POST /functions/v1/<name>`; gzip on |
| Auth | `Authorization: Bearer <user JWT>`; publishable key in `apikey` |
| Envelope (screen RPCs) | `{ "etag": "…", "as_of": "2026-12-01T08:00:00Z", "not_modified": false, "data": {…} }`; when the caller's `p_etag` matches → `{ "etag": "…", "not_modified": true }` (≈ 60 B) |
| Money in payloads | `{ "m": 250000, "c": "XOF" }` (minor units + currency). Each screen payload also returns `ref` values already converted to the user's reference currency (`"r": 250000`) so the phone does no FX for server-computed totals; the phone converts only for display switches (peg + `fx` block) |
| Dates | ISO 8601 UTC; local dates as `YYYY-MM-DD` in the user's zone |
| Reason codes | alerts and scores return `{code, params}`; texts live in `shared/i18n` (FR/EN), so the server never sends prose |
| Errors | **As built in B1** (`core.api_error`, PostgREST custom error): HTTP status per code (INVALID 400, FORBIDDEN 403, NOT_FOUND 404, CONFLICT 409, REJECTED 422, MIN_VERSION 426, RATE_LIMITED 429 + `Retry-After`), body `{ "code": "CONFLICT|REJECTED|RATE_LIMITED|NOT_FOUND|FORBIDDEN|MIN_VERSION|INVALID", "message": "<message_key>", "details": null, "hint": "<retry_after_s>|null" }`; `message_key` texts in `shared/i18n`. Schema: `shared/schemas/common.json#/$defs/error` |
| Pagination | keyset: `p_cursor` (opaque) → `next_cursor` or null |
| Idempotency | every mutation carries `p_client_id` (UUID v7); a repeat returns the stored result |
| Timeouts (app) | 15 s, 2 retries with backoff (TECH_ANALYSIS §6) |
| Size column below | typical gzip size at demo data [assumed, measured in B6] |

---

## 2. Contracts per screen

### 2.1 Launch and onboarding (TECH_ANALYSIS §1)

| Screen | Call | Request | Response `data` (fields) | Size |
|---|---|---|---|---|
| Splash / health | `api.health_public()` (anon) | — | `status`, `min_version`, `maintenance` | 0.1 KB |
| Country picker | `api.countries(p_lang)` (anon; also bundled in the app, call only refreshes) | `p_lang` | `[{iso2, name, dial_code, profile_id, timezones[], operators[]}]` | 6 KB (bundled) |
| Legal texts | `api.legal_texts(p_lang)` (anon) | | `[{kind, version, body_md}]` | 8 KB |
| Guided tour | none (bundled JSON demo data, works offline) | — | — | 0 |
| Continue in demo | Edge `account-demo-start` | `{persona: 'dakar_salaried'|'abidjan_trader'|'diaspora_investor', lang, country}` after `auth.signInAnonymously()` | `{user_id, persona, accounts_count}` (clone in < 2 s) | 0.2 KB |
| Sign-up | Supabase Auth `signUp(email, password)` → e-mail OTP → `verifyOtp` | | session | — |
| Device registration | `api.register_device` | `{p_device_id, label, platform, os_version, app_version, security_level, unlock_method}` | `{new_device: bool}` (writes `new_device` event) | 0.1 KB |
| Consents | `api.record_consents` | `[{kind, granted, text_version}]` | `{ok}` | 0.1 KB |
| Card scan | `api.save_card` | `{bin6, last4, brand, source}` | `{bank: {id, name} | null, brand, banks_for_country: [{id,name}]}` — one card per user (upsert); bank and brand from `ref.card_bins` when the BIN is known; fictitious banks of the profile country; 20/hour; `card.format` / `card.brand` / `card.source` (400) (**B8.9**) | 0.5 KB |
| Pick bank | `api.set_card_bank` | `{bank_id}` | `{ok, bank{id,name}}` — a fictitious bank of the profile country or `bank_demo` ("Autre banque"); `card.none` (404), `card.bank` (400) (**B8.9**) | 0.1 KB |
| Questionnaire | `api.save_questionnaire` | `{section, answers, version}` | `{risk_profile?}` | 0.1 KB |
| Link account | Edge `provider-link-start` → `provider-link-complete` | `{institution, scopes}` → `{link_id, approve:true}` | consent descriptor `{institution_name, scopes[], history_days, simulated:true}` → `{accounts:[{id, kind, display_name, currency, balance}]}` | 1 KB |
| Bootstrap (each login/launch online) | `api.bootstrap(p_etag)` | | `profile{language,country,timezone,ref_currency,risk_profile,hide_amounts_in_push,is_demo}`, `min_version`, `learning{active, days, ops}`, `consents_current[]`, `card{brand,last4,bank_name}`, `devices_count`, `flags{}` | 1.5 KB |

### 2.2 Home (§2.1)

`api.get_home(p_etag)` — one call.

| Field | Content |
|---|---|
| `networth` | `{net, assets, liabilities}` in ref currency; `change_day {abs, pct}`, `change_month {abs, pct}`; `as_of` |
| `spark_30d` | 30 points `[date, net]` |
| `alerts` | `{open_count, top: {id, kind, band, score, reason: {code, params}, created_at}}` |
| `budget` | `{month, spent, budgeted, left, worst: {category_id, pct}}` |
| `market_strip` | 5 × `{instrument_id, name, price, change_pct, as_of, delayed: true, proxy_of}` |
| `learning` | `{active, days, ops}` (drives the learning card) |
| `fx` | `{EUR: 655.957, USD: x, XAF: 1}` per 1 unit vs XOF for display switches |
| `accounts` | **(design, BACKEND_NEEDS #1)** `[{id, kind, display_name, institution, balance_ref}]` (≤ 8, card carousel) |
| `counts` | **(#1)** `{accounts, positions}` |
| `top_mover` | **(#2)** `{instrument_id, name, change_30d_pct, spark_30d[30]}` or null when no position |
| `top_category` | **(#3)** `{category_id, spent_ref, share}` — biggest spending category this month |
| `uncategorised_count` | **(#4)** number of month rows with `category_source='none'` |
| `alerts.to_confirm_count` | **(#5)** alerts with status `awaiting_user` (inside `alerts`) |

Size ≈ 2.5 KB; `not_modified` most opens.

### 2.3 Accounts and transactions (§2.2)

| Screen | Call | Request | Response | Size |
|---|---|---|---|---|
| Accounts list | `api.list_accounts(p_etag)` | | `[{id, kind, display_name, institution, operator, iban_masked, msisdn_masked, currency, balance, balance_ref, last_sync_at, history_available, simulated:true}]` | 1 KB |
| Account detail (list) | `api.get_transactions` | `{p_account_id?, p_cursor, p_limit=50, p_filters{category_id[], min, max, from, to, q}}` | `items[{id, booking_ts, cdt_dbt_ind, amount, amount_ref, label, cp_name, category_id, category_source, op_type, status, alert_id?}]`, `next_cursor` | 4 KB / 50 rows |
| Sync (offline cache) | `api.sync_transactions(p_cursor, p_limit=200)` | | same row shape + `account_id, row_version, updated_at`; `next_cursor`, `has_more` | 12 KB / 200 rows |
| Pull-to-refresh | Edge `provider-sync` | `{account_ids?}` | `{new_count, balances[]}` (new rows then come by `sync_transactions`) | 0.3 KB |
| Transaction detail | `api.get_transaction(p_id)` | | all ISO fields in plain names: `counterparty{name, iban_masked, msisdn_masked, bic}`, `references{end_to_end_id, tx_id, operator_ref}`, `type_label_key`, `value_date`, `charges`, `momo{op_type, agent_id, balance_after}`, `category{id, source}`, `score{total, band, reasons[]}?`, `similar_count` | 1.2 KB |
| Change category | `api.set_category` | `{p_client_id, p_tx_id, p_category_id, p_base_version, p_create_rule: bool, p_apply_to_similar: bool}` | `{status: applied|conflict, updated_count, rule_id?}` | 0.2 KB |
| Rule preview | `api.preview_rule` | `{p_tx_id, p_category_id}` | `{match: {field, type, pattern}, similar_count, sample[3]}` | 0.6 KB |

### 2.4 Portfolio (§2.3)

| Screen | Call | Request | Response | Size |
|---|---|---|---|---|
| Positions + allocation | `api.get_portfolio(p_etag)` | | `positions[{instrument_id, name, class, currency, qty, avg_cost, last_price, price_as_of, freshness: 'delayed'|'monthly'|'manual', value, value_ref, unrealised, unrealised_pct, realised, proxy_of}]`, `real_estate[{id, name, value_ref, valued_on, stale: bool}]`, `debts[{id, name, lender, balance_ref, rate_bp, monthly_payment}]` (**lender: BACKEND_NEEDS #7**), `allocation{class[], currency[], country[]}` (`{key, value_ref, share}`), `totals`, **`change_month{abs, pct, from, to}`, `series_as_of` (B8.1)** | 4 KB |
| Add trade | `api.add_trade(p_client_id, p_id, p_instrument_id, p_side, p_trade_date, p_quantity, p_price_minor, p_currency, p_fees_minor)` (**built B8.2**, migration `20261205000100_add_trade`) | price and fees in **minor units of `p_currency`** (one currency per position) | `{status: applied, id, position}` or `{status: rejected, reason_key: trade.sale_exceeds \| trade.currency, held? \| currency?}`; invalid input raises `trade.invalid` / `trade.instrument` / `trade.date`; idempotent on `p_client_id`; the `core.trades` trigger enqueues the recompute | 0.3 KB |
| Instrument search | `api.search_instruments(p_q)` | | `[{id, name, class, currency, proxy_of}]` ≤ 20 | 1 KB |
| Real estate | `api.upsert_real_estate(p_client_id, p_id, p_name, p_country, p_currency, p_value_minor?, p_valued_on?, p_base_version?)`, `api.add_valuation(p_client_id, p_real_estate_id, p_value_minor, p_valued_on)` (**built B8.3**, migration `20261206000100_real_estate_routes`) | create: value + date **required** (first valuation, same transaction; else `{status: rejected, reason_key: real_estate.value_required}`); edit: name / country with `p_base_version` (optimistic, like `upsert_debt`), optional value + date add an estimate; **currency fixed once created** (`rejected`, `real_estate.currency`); country ∈ `ref.countries` or null; date ≤ tomorrow | `{status: applied, id, row_version}` / `{status: conflict, current}`; `add_valuation` → `{status: applied, id, real_estate_id, value{m,c}, valued_on}`; invalid input raises `real_estate.invalid` / `real_estate.date`, another user's property `real_estate.not_found`; idempotent on `p_client_id`; the valuations trigger enqueues the recompute | 0.1 KB |
| Debts | `api.upsert_debt` (B4) | debt fields incl. `lender` (#7); P5 (B8.3) sends `principal_minor = max(stored principal, balance)` (the form does not ask the principal) | `{status: applied, id, row_version}` / `{status: conflict, current}` | 0.1 KB |
| Asset detail | `api.get_asset(p_instrument_id, p_range '3M'|'1Y'|'5Y', p_etag)` | | `candles[[d,o,h,l,c]]` (≤ 260 for 3M/1Y; **5Y = monthly candles, ≤ 60 — BACKEND_NEEDS #8**), `stats{last, change_1d, change_1y, vol_ann, beta, benchmark}`, `my_position?`, `attribution_text_key` | 6 KB |

**App use (B8.1, migration `20261204000100_portfolio_p1`)**: P1 Portefeuille (S4, default section) calls `get_portfolio` through the payload cache with its etag when the section is shown (not again within 60 s) and on pull. Added: `change_month` = change of the investments (positions + real estate, cash excluded) between the latest batch day `to` and the latest day ≥ 30 days earlier `from`, from `analytics.portfolio_daily`, **buys / sells removed** (Σ `flow_ref_minor`), real estate first valued inside the window left out, debts not included; `pct` on the `from` value; null without 30 days of series. `series_as_of` = latest batch day. `real_estate[].stale` = valued more than **6 months** ago (design B10 §4; was 1 year). The app shows hero = `totals.investments_ref − totals.debts_ref` ("Valeur nette"), the change "sur 1 mois", "Cours au …" = newest delayed `price_as_of`; G4 / B11 merge `etf` + `index_proxy` into "Fonds" and `commodity` / `fx` into slot 6; B10 proxy subtitle uses the ticker (`instrument_id`), the position's `proxy_of` holds the underlying name. Measured on dev: a 3-position + 1-property user ≈ 3 KB raw.

### 2.5 Markets (§2.4)

`api.get_markets(p_etag)` → `groups[{key: 'indices'|'metals'|'energy'|'agri'|'crypto'|'fx', items[{instrument_id, name, class, currency, unit, price, change_pct, change_30d_pct, spark_30d[≤30], as_of, freshness: 'delayed'|'daily'|'monthly'|'peg', proxy_of}]}]`, `attributions[]` (i18n keys `attr.*`). **As built in B3**: `change_30d_pct` + `spark_30d` added for design B9 (Home strip and P7 show change and sparkline over 1 month); names in the profile language; the `fx` group holds `EURXOF` (peg, constant) and `USDXOF` (655.957 / ECB-or-hourly USD rate) — one row covers XOF and XAF (same parity). Home's 5-quote strip is a client-side pick from this payload (`SPY`, `XAU`, `COCOA`, `BTC`, `EURXOF`) until `get_home` (B4/B5) embeds it. Size: see CHAIN_LOG B3 (measured).

**App use (B7.6)**: P7 Marchés (S4) calls `get_markets` through the payload cache with its etag when the section is shown (not again within 60 s) and on pull — never on the Home refresh. Measured on dev 2026-11-30: 32 instruments, **14.8 KB raw / 4.1 KB gzip**, `not_modified` 66 B. The app formats prices in the instrument's currency and unit (`unit` `oz|bbl|t|lb` → `$/oz`, `$/b`, `$/t`, `$/lb`), shows `change_30d_pct` + `spark_30d` (B9), subtitles from `freshness` / `proxy_of` (proxy only on `class = 'etf'`) and the date when a delayed/daily `as_of` is older than 7 days; `attributions` keys are read from `shared/i18n` `attr.*`. No watchlist RPC: the validated P7 is the fixed grouped universe (CHAIN_LOG B7.6).

### 2.6 Spending (§2.5)

| Screen | Call | Response | Size |
|---|---|---|---|
| Month overview | `api.get_spending(p_month, p_etag)` | `by_category[{category_id, spent, prev_month, change_pct}]`, `indicators{savings_rate, reste_a_vivre, fixed_share, mom_change}`, `income`, `uncategorised_count` | 2 KB |
| Flows (Sankey) | `api.get_flows(p_month, p_etag)` | `nodes[{id, kind: income|category|savings, label_key|name}]`, `links[{source, target, value}]` (≤ 25 links; small categories grouped "Autres") | 1.5 KB |
| Budgets | `api.get_budgets(p_month, p_etag)` | **as built B7.5**: `{month, closed, ref_currency, spent, budgeted, left, items[{id, category_id, amount, spent, left, pct, state: ok|80|100, recurring, month, row_version}]}`, items highest `spent/amount` first | 1 KB |
| Edit budget | `api.upsert_budget(p_client_id, p_id, p_category_id, p_amount, p_month?, p_base_version?)` | `{status: applied, id, row_version}` or `{status: conflict, current}` | 0.1 KB |
| Delete budget | `api.delete_budget(p_client_id, p_id)` (B7.5) | `{status, deleted}` | 0.1 KB |
| Categories & rules | `api.get_categories(p_etag)` | `tree[{id, parent_id, name, icon, is_user, hidden}]`, `rules[{id, field, type, pattern, category_id, source}]` | 3 KB |
| Edit category / rule | `api.upsert_category`, `api.upsert_rule`, `api.delete_rule` | `{status}` | 0.1 KB |

**Definitions fixed in B7.3** (the app computes both calls on its local cache, offline-first — `app/src/lib/spending.ts`, tested; the SQL RPCs built in B7.4 give the same numbers, checked live on 3 months, CHAIN_LOG B7.4):
- Month = local month in `profiles.timezone`; amounts = `amount_ref` (else the row amount); `RJCT` rows ignored.
- `spent` = money out (DBIT) in every category except `savings*` and `transfers.internal`, **uncategorised included** (they are also counted in `uncategorised_count`); `by_category` = top-level categories with money out, `spent` descending, uncategorised excluded (G3 §6). `prev_month` = whole previous month; `change_pct` null when the previous month had 0 in that category.
- `income` = money in (CRDT) filed under `income*`; other credits (refunds, own-account transfers, uncategorised deposits) are not income.
- `fixed` = money out in `ref.categories.is_fixed_charge` categories. `savings_rate = (income − spent) / income`, `reste_a_vivre = income − fixed`, `fixed_share = fixed / income` (all null when `income = 0`); `mom_change` = spent vs the previous month **up to the same point of the month** (whole months once the month is closed), null when the previous month had no spending.
- Added to the response: `spent`, `fixed`, `prev_spent`, `closed` (month over), `income_sources[{id, amount}]` (income sub-categories, for G5).
- `get_flows`: one hub; sources = income sub-categories (≤ 6, rest "Autres revenus"); uses = top 6 categories (the "Autres" category excluded) + "Autres" (the rest, "Autres" and the uncategorised) + "Épargne" (`income − spent` when > 0); spending above income → an "Épargne" **source** of the gap and no Épargne use.

**Budgets (B7.5, migrations `20261203000100_budgets`, `…0200_budgets_version`)**:
- A budget is set on a **top-level spending category** (a ref root other than `income` / `savings`, or a top-level user category `u:<uuid>`; `budget.category` otherwise); `amount` in minor units of the profile `ref_currency` (stored with it, converted if the reference currency changes); `month` null = recurring (the app only creates these), `'YYYY-MM'` = override for that month; one budget per category and month (`budget.exists`).
- `spent` = that category's `by_category.spent` of `get_spending` for the month (same rows, same exclusions, sub-categories included); `pct = round(spent × 100 / amount)`; `state` `ok` < 80, `80` for 80-99, `100` from 100 (the app's C17 colour uses B6's > 100 for "over").
- **Alerts** (`core.check_budgets`, run by a statement trigger after every insert / update of `core.transactions` and after `upsert_budget`): 80 % then 100 % raise one `core.alerts` row `kind 'budget'`, `band 'info'`, `status 'open'`, reason `{code: budget80|budget100, params{budget_id, category, pct, month, last_day, budgeted, left, currency}}` **once per budget and month** (`notified_80` / `notified_100` hold the month); crossing straight to 100 % raises only `budget100`; the newer alert closes the older one; past months' open budget alerts are closed. An edit (or a deletion) that drops the current month below 80 % (resp. 100 %) re-arms the thresholds and closes the open alert (N §4). The bookkeeping does not bump `row_version`.
- `get_home.budget` = `{month, spent, budgeted, left, worst{category_id, pct, spent, budgeted, left}}` from the same function (null without budget).

### 2.7 Risk (§2.6)

`api.get_risk(p_etag)` →

| Field | Content |
|---|---|
| `as_of` | batch date |
| `figures` | `[{metric: vol_ann|beta|var95_1d|cvar95_1d|var95_1m|cvar95_1m|max_drawdown, value, value_ref, n_obs, method_key, status: ok|insufficient}]` |
| `var_details` | `{var95_1m_hist, n_windows}` or null |
| `drawdown` | ≤ 260 points `[d, dd]` |
| `exposures` | `{class[], currency[], country[], sector[]}` |
| `concentration` | `{threshold_pct, breaches[{key, share}]}` |
| `excluded` | `[{name, value_ref, reason: 'real_estate'|'monthly_price'|'insufficient_history'}]` |
| `minimums` | thresholds used (ARCHITECTURE §14) for the "Données insuffisantes" texts |

≈ 4 KB. Concentration threshold edit: `api.set_concentration_threshold(p_pct)`.

**App use (B8.4, no server change)**: P8 Risque calls `get_risk` through the payload cache with its etag when the section is shown (not again within 60 s) and on pull. Tiles: `vol_ann`, `max_drawdown` (drawdown summary also uses this figure: the `drawdown` series is thinned and its lowest point can be shallower), `var95_1m.value_ref`, `beta` (`method_key = risk.method.beta_own_benchmark` → "Vous détenez le marché de référence"); "Données insuffisantes" says "Il faut {minimums.*_returns} jours de cours, vous en avez {n_obs}". The VaR sheet shows `var95_1d`, `cvar95_1d`, `var95_1m`, `cvar95_1m` (amount `value_ref` + share). `exposures` cover the whole wealth (bank `cash` / `momo` included): the app merges classes like G4 and says so under the list. `set_concentration_threshold` is called **online** (not the outbox); its `concentration` block replaces the shown one at once. Measured on dev: `get_risk` ≈ 5.5 KB raw / 1.5 KB gzip (151 drawdown points).

### 2.8 Performance (§2.7)

| Call | Response | Size |
|---|---|---|
| `api.get_performance(p_period '1M'|'YTD'|'1Y'|'ITD', p_etag)` | `{period, start, end, twr, irr, annualised, pnl_ref, contributions{instrument[], class[]} ({key, name, avg_weight, return_ref, contribution, currency_effect}), currency_effect_total, status}` | 2.5 KB |
| `api.get_performance_custom(p_from, p_to)` | same shape; computed live in SQL (ARCHITECTURE §14), ≤ 2 years; rate limit 20/user/hour | 2.5 KB |

**App use (B8.4, no server change)**: P9 period bar Mois · Année · Depuis le début · Personnalisée → `1M` · `YTD` · `ITD` (payload cache per period, etag) · `get_performance_custom` live (not cached; 429 → "Trop de périodes demandées"). `contributions[].contribution` and `currency_effect_total` are **fractions of the return**: the app shows them as signed points ("+4,6 pts"), not amounts (the G7 / "Effet de change" previews show F amounts; a per-row `contribution_ref` amount would need the batch — open for B10). Class rows merged like G4 (`etf` + `index_proxy` = Fonds). Measured on dev: `get_performance` ≈ 0.95 KB raw / 0.4 KB gzip; `get_performance_custom` SQL 17-172 ms (first call cold), 5 windows of ≈ 2 years.

### 2.9 Alerts centre (§2.8)

| Call | Request | Response | Size |
|---|---|---|---|
| `api.list_alerts(p_status 'open'|'all', p_cursor)` | | `items[{id, kind, band, score, status, reasons[{code, params}], tx{id, amount, cp_name, booking_ts}?, created_at, answered_at, decision{value, at}?}]` | 3 KB / 20 |
| `api.get_alert(p_id)` | | + `score_breakdown{a_thr, a_if, f, m, learning, reasons[{code, params, s?, weight?}], bumps[{code, value}]}` (for the "Pourquoi ?" sheet), `timeline[{status, at}]`; **B8.5**: `tx` with `account{id, kind, display_name, institution}` and `op_type` (B13 "Compte"), `bank{id, name, phone}` (B14; `ref.banks.phone`, null for the fictitious banks → B14 "no bank phone" state), `answered{answer, at, device_id}` (B13 "déjà répondu sur un autre appareil": the app compares `device_id` with its own) | 1.5 KB |
| `api.answer_alert` | `{p_client_id, p_alert_id, p_answer: 'me'|'not_me', p_device_id}` (after local sensitive-action gate) | `{status: confirmed_by_user|escalated|<unchanged for the bank band>, already_answered: bool, answer?}` (idempotent by `p_client_id`; 10/min) | 0.2 KB |
| Realtime | channel `alerts:user` (Postgres Changes on `core.alerts`, RLS) | insert/update rows (same shape as list item) | 0.5 KB/event |

**B8.5 app use.** L1 = `list_alerts('open')` (cached in the local `alerts` table), history = `list_alerts('all')` paged by `next_cursor`; B13 / B14 = `get_alert` (cached in `kv`, polled every 30 s while open, reloaded on every Realtime event). Reason weights are score points (0-100): B15 says "Compte beaucoup" when a reason weighs ≥ 35 % of the alert score. B13 answers go through the outbox (`apply_mutations` rpc `answer_alert`, args `{alert_id, answer: me|not_me, device_id}`; the outbox `client_id` is the idempotency key), after the local sensitive-action gate (system prompt, or the app PIN sheet when the plan confirms with the PIN).

### 2.10 Settings (§2.9)

| Call | Purpose |
|---|---|
| `api.update_settings(p_client_id, {ref_currency, language, country, timezone, hide_amounts_in_push, data_saver, lock_delay_s, notif_prefs{security, budgets, markets}, first_name})` | settings (built B6, §6) |
| `api.list_devices(p_current)` → `{devices[{id, model, platform, last_active_at, first_seen_at, approx_city (null: no IP geolocation in the prototype), is_current}]}` (current first, then last activity; revoked hidden) | devices list (B23, **B8.7**) |
| `api.revoke_device(p_device_id, p_current)` → `{ok, already}` | remote sign-out of one own device (**B8.7**, RPC instead of an Edge function): `revoked_at`, push token cleared, its auth session (`core.devices.auth_session_id`, from the JWT `session_id` at `register_device` / `device_status`) deleted, event `device_revoked`; other user's / unknown → `device.unknown` |
| `api.revoke_other_devices(p_current)` → `{ok, revoked}` | "Se déconnecter partout" (**B8.7**): every other device revoked and every other auth session of the user deleted; event `sign_out_all`; 10/h |
| `api.device_status(p_device_id)` → `{revoked, known}` | called by the app at start and on return to the foreground (**B8.7**): a revoked device goes to sign-in (O9); refreshes `last_seen_at` + session link |
| `bootstrap.profile` + `created_at`, `concentration_threshold_pct` | S7 profile card and "Seuil de concentration" value (**B8.7**) |
| `api.record_security_event({type, details})` | app-side events (whitelist: pin_failed, settings_changed, device_security_changed, sign_out) |
| `api.register_push_token(p_device_id, p_token, p_enabled = true)` | push (**B8.6**): own, non-revoked device only (`device.unknown` / `device.other_user` / `device.revoked`); token 10-300 chars `[A-Za-z0-9_:[]-]` (`push.token`); a token lives on one device (re-registered elsewhere → cleared on the old one); `p_enabled=false` keeps the token with push off (Android permission denied); null token = off. Returns `{ok, push_enabled}` |
| Edge `account-export()` → `{url, expires_at, bytes}` | data export (sensitive action, gated in the app; **B8.8**): `api.export_data` (service role) builds one JSON (`format: goldenpiece-export`, version 1: profile, consents, questionnaire, bank links, accounts, transactions + MoMo, cards, categories, rules, budgets, trades, corporate actions, real estate + valuations, debts, alerts, known payees, security events, devices without push token / session id), uploaded to private bucket `exports/<uid>/goldenpiece-<ts>-<rand>.json`, signed URL 24 h; event `export`; 3/hour; demo → 403 `export.demo`. Hourly `gp-export-sweep` → `{sweep: true}` + cron secret deletes files older than 24 h |
| Edge `account-delete({confirm: 'SUPPRIMER'})` → `{deleted, files_left}` | deletion (sensitive action, gated in the app; **B8.8**): `'SUPPRIMER'` or `'DELETE'` (EN), else 400 `delete.confirm`; `api.account_delete` (service role) writes `ops.audit_log` `account.delete`, deletes the auth user (every row cascades), returns the export files, removed from Storage; 5/hour |
| Edge `account-demo-reset()` | demo clones only: re-anchor template |
| `api.reset_consent(kind, granted)` | consents |

### 2.11 Offline replay

`api.apply_mutations(p_items jsonb)` — `[{client_id, rpc, args}]` (≤ 20;
`rpc` ∈ (built in B6: update_settings, upsert_debt, save_questionnaire; B7/B8 add) set_category, upsert_rule, delete_rule, upsert_budget,
upsert_category, add_trade, upsert_real_estate, add_valuation,
upsert_debt, update_settings, answer_alert (B8.5)) → `[{client_id, status:
applied|duplicate|conflict|rejected, reason_key?, current?}]`.

**B8.3 app-side args** (routed by migration `20261206000100_real_estate_routes`): `upsert_real_estate {id, name, country, currency, value_minor?, valued_on?, base_version?}`, `add_valuation {real_estate_id, value_minor, valued_on}`, `upsert_debt {id, name, lender, currency, principal_minor, balance_minor, annual_rate_bp, monthly_payment_minor, start_date, end_date, base_version}`. `get_portfolio.real_estate[]` also carries `value{m,c,r}`, `country`, `currency`, `row_version`; `debts[]` carries `balance`, `principal`, `start_date`, `end_date`, `row_version` (used to prefill P4 / P5).

**B7.2 app-side args** (what the app queues; **routed since B7.4**, migration `20261202000100_categories_spending`). The outbox `client_id` is the idempotency key, so args carry no `p_client_id`:

| rpc | args | server effect (to build) |
|---|---|---|
| `set_category` | `{tx_id, category_id, base_version, apply_to_similar, similar_ids[], create_rule, rule: {id, field:'remittance', type:'contains', pattern} \| null}` | sets `category_id`, `category_source='user'` on `tx_id` (conflict when `row_version ≠ base_version`) and on `similar_ids` that still have the same `cp_key`/label (no version check: "apply to similar" is a bulk choice); inserts `core.cat_rules (id = rule.id, user_id, source 'user', created_from_tx = tx_id)` when `create_rule` |
| `upsert_rule` | `{id, field, type, pattern, category_id}` | upsert the user's rule (pattern stored as typed, matched through `core.norm_text`) |
| `delete_rule` | `{id}` | delete the user's rule |
| `upsert_category` | `{id, parent_id \| null, name, badge \| null, hidden, move_to?}` | upsert `core.user_categories`; `badge` = one of the 12 C21 palette keys (stored in `icon`); `hidden = true` hides its sub-categories too and moves their operations and rules to `move_to` (else the parent, else `other`), deletes their budgets. **Built B7.4**: `parent_id` nullable, no FK; trigger `core.check_parent_category` (null, a ref id, or a top-level user category of the same user: two levels at most) |
| `upsert_budget` (B7.5) | `{id, category_id, amount, month?, base_version \| null}` | `api.upsert_budget` (create when `id` is new; `base_version` checked on edits) |
| `delete_budget` (B7.5) | `{id}` | `api.delete_budget` (its open alert closed) |
| `add_trade` (B8.2) | `{id, instrument_id, side: buy\|sell, trade_date, quantity, price_minor, currency, fees_minor}` | `api.add_trade` (P3). Sale > held (splits after the trade date applied) → `rejected` with `reason_key = trade.sale_exceeds`; another currency than the position's → `trade.currency`. A rejected result keeps its `reason_key` in the `apply_mutations` item (B8.2: business refusals returned as `{status: rejected}` are no longer reported as `applied`) |

**User category ids** (B7.4): `'u:<uuid>'` everywhere (transactions, rules, budgets, `get_categories`, the app); mutations also accept a bare uuid (`core.cat_id`). Rule patterns are stored as typed (the app writes capitals) and matched as `core.norm_text(pattern)` inside `norm_text(remittance || ' ' || cp_name)`; user rules: longest pattern first (as the app's `pickRule`), then priority, id.

Unknown `rpc` → `rejected` with `reason_key = mutations.unknown_rpc`: the app **parks** such items (kept, retried at the next app open) instead of dropping them, so an app newer than the API loses nothing.

### 2.12 Bank dashboard (§2.10) — analyst role, aal2

| Call | Response | Size |
|---|---|---|
| `api.analyst_queue(p_status, p_cursor)` | `items[{alert_id, created_at, score, band, kind, reasons[], user_ref (short hash), country, bank_id, status, age_min, tx{amount, op_type, cp_name}, decided{by, at, simulated}?}]` (**band, tx, decided: BACKEND_NEEDS #9**) | 4 KB / 50 |
| `api.analyst_alert(p_alert_id)` | `alert`, `score_breakdown{a_thr, a_if, f, m, rules[{code, weight}], bumps[{code, value}]}` with `reasons[{code, params, weight}]` and `user_events[{type, at}]` (notification sent, answer) (**BACKEND_NEEDS #10**), `features`, `tx` (full ISO fields), `history_90d[{booking_ts, amount, cp_name, category_id, score}]`, `security_events_30d[]`, `devices[{label, security_level, created_at}]`, `previous_decisions[]`, `user_answer` | 15 KB |
| `api.analyst_decide({p_alert_id, p_decision, p_comment})` | `{status, param_changes[]}` → push to user | 0.3 KB |
| `api.ops_metrics()` | push latency p50/p95 24 h, score latency, Groq backlog, last batch, quotas used, model eval, funnel counts | 3 KB |
| `api.ops_series(p_days)` | per-day alerts by band, push p95, score p95 (B9.4) | 2 KB |
| `api.scoring_params()` / `api.reset_params(scope)` | params + change log | 5 KB |
| Realtime | channel on `core.alerts` filtered by analyst RLS | 0.5 KB/event |

### 2.13 Data budget check

Daily normal use (10 opens, mostly `not_modified`): bootstrap 1.5 +
home 2.5 + 3 screens × 3 KB + 50 new transactions 3 KB + alerts 3 KB
+ overheads (headers, TLS) ≈ **60-150 KB/day** ≪ 1 MB. First sync:
bootstrap + home + accounts + 12 months (≈ 2,200 rows = 11 pages ×
12 KB) + portfolio + categories ≈ **160 KB** ≪ 2 MB (the bundled
country list, fonts and tour data are in the APK).

**Measured B7.6** (`app/scripts/data-budget.mjs`, anonymous `dakar_salaried` demo on dev, bodies gzip + ≈ 2.1 KB request/response headers per call, TLS not counted): first sync **90 KB** on the wire (991 rows, 5 pages of 200 = 594 KB raw → 63 KB gzip; `get_markets` 4.1, `get_categories` 1.3, `get_home` 1.1 KB gzip); an open with every etag `not_modified` **13 KB** (6 calls, headers dominate); an open where Home and markets changed **18 KB**; day model 10 opens + 2 pulls **≈ 145 KB typical, ≈ 175 KB worst case** (Home + markets new on every open) → **≈ 350 KB over 2 days** ≪ 1 MB/day. Realtime (alerts channel) adds its heartbeat while the app is in the foreground only. Phone check: DEVICE_TEST #8.

---

## 3. Edge Functions (server-to-server)

| Function | Called by | Contract |
|---|---|---|
| `provider-tick` | pg_cron (every minute, only if due entries) | `{link_ids?}` → materialises due template entries + security events → `ingest` |
| `ingest` | provider-* (in-process module, also HTTP for callbacks) | `{user_id, account_id, entries: ProviderEntry[]}` → `{inserted, scored, alerts}` |
| `categorise-llm` | pg_cron every 5 min if backlog | batch ≤ 40, Groq JSON mode, writes `category_source='ai'` |
| `market-refresh` | pg_cron (*/10 crypto, */15 quotes, hourly FX) | `{kind}` → upserts `mkt.*`, bumps `mkt.version` |
| `market-eod` | pg_cron 22:30 UTC Mon-Fri; FRED 14:00 UTC daily | daily bars, Frankfurter, FRED |
| `notify` | pg_net from `api.analyst_decide`, reminders, budget alerts, **concentration breach (nightly batch), learning finished** (BACKEND_NEEDS #6) | `{user_id, alert_id, kind}` → Expo push **data message** `{type, channel, alert_id?, title_key, args{op_type, operator, payee_short, time, bank, category, asset, share, threshold, pct, month, last_day, amount?, left?, budgeted?}, sent_at}`; payee shortened server-side ("Awa K."); `amount` only when the user turned "Montants visibles" on (BACKEND_NEEDS #6); budget types (B7.5) carry `pct`, `month`, `last_day` and, with amounts visible, `left` / `budgeted` as `{m, c}`. **B8.6**: `type = cancel` `{type, channel: security, alert_id, silent: true, sent_at}` when a 40-70 alert leaves `awaiting_user` without escalation (answered "me", closed) — the app dismisses notification `alert_id` on every device; reminder / bank alerted / decision reuse the alert id as notification id (replace). App renders the text from `N.*` keys (FR/EN). Latency: `ops.push_latency(p_since)` → `{n, p50_ms, p95_ms, max_ms, by_status}` from `push_log.created_at` (queued) to `sent_at` (Expo answered) |
| `dispatch-batch` | pg_cron 02:00 UTC + every 5 min if `ops.recompute_queue` not empty | GitHub `POST /repos/Johnfrancis6/GOLDENPIECE/actions/workflows/<file>/dispatches` |
| `simulated-analyst` | pg_cron every 2 min (S2-4, accepted) | decides escalated alerts of persona-based users older than 10 min from ground truth, `simulated=true` |
| `account-cleanup` | pg_cron 03:00 UTC | deletes expired demo clones, exports, old rows (DATA_MODEL §5) |
| `health` | UptimeRobot | `200 {ok}` / `503 {failing:[…]}` |

---

## 4. Event flows (sequence diagrams)

### 4.1 New transaction → categorise → score → alert/push → answer → bank → tuning

```mermaid
sequenceDiagram
  autonumber
  participant CR as pg_cron
  participant PT as provider-tick
  participant SIM as sim (templates)
  participant IN as ingest
  participant DB as Postgres core/ops
  participant ST as Storage (IF model)
  participant EX as Expo Push → FCM
  participant APP as App
  participant RT as Realtime
  participant AN as Analyst dashboard
  CR->>DB: due entries since watermark?
  CR->>PT: pg_net POST (only if > 0)
  PT->>SIM: read entries anchor+offset ≤ now
  PT->>IN: ProviderEntry[]
  IN->>DB: upsert transactions (ingested_at = t0)
  IN->>DB: rule + keyword categorisation (no LLM here)
  IN->>DB: features (SQL fn: profiles, velocity, security events)
  IN->>ST: model JSON (cached per isolate)
  IN->>IN: A_thr, A_if, F, M → S, band
  IN->>DB: insert score; if S ≥ 40 insert alert
  alt band = ask (40-70)
    IN->>EX: push "C'est bien vous ?" (amount hidden), actions Oui/Non
    IN->>DB: alerts.push_sent_at (t1; t1 − t0 ≤ 5 s p95)
    DB-->>RT: alert insert → app if foreground
    APP->>APP: tap action → open app → sensitive-action gate
    APP->>DB: api.answer_alert(me | not_me)
    alt me
      DB->>DB: known payee + z0 +0.10 (bounded), param_changes
    else not_me
      DB->>DB: status escalated → analyst queue
    end
  else band = bank (> 70)
    IN->>DB: status escalated
    IN->>EX: push "Opération signalée à votre banque"
  end
  DB-->>RT: escalated alert → dashboard
  AN->>DB: api.analyst_decide(fraud | legit, comment)
  DB->>DB: user z0 ±0.25 (bounded), audit_log, param_changes
  DB->>EX: via notify: "Votre banque a confirmé : …"
  DB-->>RT: status update → app
  Note over DB: Monday batch: rule weights ±3 from 28-day precision (bounded)
  Note over CR: unanswered 15 min → one reminder; stays open, never sent to bank
```

Asynchronous LLM path: rows left `category_source='none'` are picked by
`categorise-llm` within 5 min; the score is **not** recomputed (it
never depended on the LLM category beyond fallback stats).

### 4.2 Market refresh

```mermaid
sequenceDiagram
  participant CR as pg_cron
  participant MR as market-refresh
  participant V as Finnhub / CoinGecko / Twelve Data / Frankfurter / FRED
  participant DB as mkt.*
  participant APP as App
  CR->>MR: kind=quotes (*/15, only symbols whose exchange is open)
  MR->>V: ≤ 12 calls spread ≤ 12/min (Finnhub /quote)
  V-->>MR: prices
  MR->>DB: upsert quotes_latest; mkt.version.etag = hash
  CR->>MR: kind=crypto (*/10) → 1 CoinGecko /simple/price call
  CR->>MR: kind=fx (hourly) → Twelve Data FX; daily 16:30 CET Frankfurter → fx_daily
  CR->>MR: market-eod 22:30 UTC → Twelve Data time_series (1 credit/symbol)
  MR->>DB: ops.job_runs (counts, errors); on 429 → back off, keep stale value
  APP->>DB: api.get_markets(p_etag) on open → not_modified or new payload
```

### 4.3 Nightly batch

```mermaid
sequenceDiagram
  participant CR as pg_cron 02:00 UTC
  participant DF as dispatch-batch
  participant GH as GitHub Actions (Python)
  participant DB as Supabase (pooler, batch_writer)
  participant ST as Storage
  CR->>DF: start
  DF->>GH: workflow_dispatch batch-nightly.yml
  GH->>DB: ops.job_runs start
  GH->>DB: read trades, balances, bars, fx, transactions (incremental)
  GH->>GH: portfolio_daily → networth_daily → risk (vol, beta, VaR/CVaR, drawdown) → exposures
  GH->>GH: performance (1M/YTD/1Y/ITD: TWR, IRR) → attribution (+ currency effect)
  GH->>GH: behaviour profiles (180 d) → learning status → concentration check
  opt Sunday
    GH->>GH: train IF → export JSON → parity test → evaluation (G7)
    GH->>ST: models/iforest/<version>.json
    GH->>DB: model_artifacts (candidate → active if parity + eval ok)
  end
  opt Monday
    GH->>DB: rule-weight update from 28-day precision (bounded, logged)
  end
  GH->>DB: upsert analytics.*; insert concentration / learning_done alerts
  GH->>DB: ops.job_runs finish (items, duration)
  DB->>DB: alerts insert → notify (push)
  Note over GH: failure → GitHub e-mail; health red if last success > 26 h
```

### 4.4 First sync (new device)

```mermaid
sequenceDiagram
  participant APP as App
  participant AU as Supabase Auth
  participant DB as api.*
  APP->>AU: email + password → session (secure-store)
  APP->>DB: register_device (new_device event)
  APP->>DB: bootstrap → profile, min_version, learning
  APP->>DB: get_home → first paint with data (≤ 5 s on 3G)
  APP->>DB: list_accounts
  loop until has_more = false (newest first)
    APP->>DB: sync_transactions(cursor, 200)
    APP->>APP: write SQLite, update cursor
  end
  APP->>DB: get_categories, get_portfolio, list_alerts(open)
  Note over APP: risk, performance, spending, markets loaded on first visit
```

### 4.5 Offline queue replay

```mermaid
sequenceDiagram
  participant UI as Screen
  participant OB as SQLite outbox
  participant SY as Sync engine
  participant DB as api.apply_mutations
  UI->>OB: mutation {client_id, rpc, args, base_version}; optimistic local update, badge "en attente"
  Note over SY: reconnect / app open / every 30 s while online
  SY->>OB: read ≤ 20 FIFO
  SY->>DB: apply_mutations(items)
  DB-->>SY: per item applied | duplicate | conflict | rejected
  SY->>OB: delete applied/duplicate
  SY->>UI: conflict → reload server value, toast "modifié sur un autre appareil"
  SY->>UI: rejected → item "refusé" + reason (e.g. sale > quantity held)
  Note over SY: network error → backoff 2 s, 8 s, 30 s, 2 min, then next open
```

### 4.6 Demo start (clone)

```mermaid
sequenceDiagram
  participant APP as App
  participant AU as Auth
  participant FN as account-demo-start
  participant DB as Postgres
  APP->>AU: signInAnonymously()
  APP->>FN: {persona, lang, country}
  FN->>DB: rate limit 5/IP/hour
  FN->>DB: profile (is_anonymous, demo_persona), provider_links, accounts
  FN->>DB: sim.links anchor_at = now (history ends now, future runs on)
  FN->>DB: copy past entries → core.transactions (shifted), trades, real estate, profiles, learning done
  FN-->>APP: ready (< 2 s target)
  Note over DB: first-session guarantee: a 40-70 entry at +3 min, a > 70 next day 10:00 local
  Note over APP: "Créer mon compte" later = upgrade the anonymous user (link e-mail + password, same user_id) — demo data is KEPT (Franco); is_anonymous=false, so the 7-day cleanup no longer applies
```

---

## 5. Contract changes from the validated design (2026-11-23)

[../design/BACKEND_NEEDS.md](../design/BACKEND_NEEDS.md) lists 10 changes;
they are now part of the contracts above (marked **#n**). Session that
implements each: #1-#5 `get_home` → B4/B5 (whichever builds `get_home`);
#6 `notify` payload + triggers → B5; #7 `debts.lender` (column exists since
B1) + `upsert_debt` and #8 5Y monthly candles → B3/B4; #9-#10 analyst
fields → B5. Institutions shown by the app are **fictitious** (design B21:
Kola Money, Savane Pay, Teranga Mobile, Lagune Cash, Sanaga Pay, Ogooué
Money; Banque Baobab, Banque du Fleuve, Banque Lagune, Caisse Sahel, Caisse
Horizon, Banque de l'Équateur, "Banque (démo)") — `ref.operators`,
`ref.banks`; the `momo.operator` of a `ProviderEntry` is a `ref.operators` id.

## 6. Built so far

| RPC / function | Since | Schema |
|---|---|---|
| `api.health_public()` (anon) | B1 | `shared/schemas/health_public.json` |
| `api.countries(p_lang)` (anon) | B1 | `countries.json` |
| `api.legal_texts(p_lang)` (anon, draft texts until B10) | B1 | `legal_texts.json` |
| `api.bootstrap(p_etag)` | B1 | `bootstrap.json` |
| `api.register_device(p_device_id, p_platform, p_app_version, p_security_level, p_unlock_method, p_label?, p_os_version?)` | B1 | `register_device.request.json` |
| `api.record_consents(p_items)` | B1 | `record_consents.request.json` |
| `api.fx_rate(p_from, p_to)` (display rate; XOF/XAF peg exact, USD from `mkt.fx_latest`) | B1 | — |
| `api.health_internal()` (service role) + Edge `health` (GET, no JWT) | B1 | `health.json` |
| `api.get_markets(p_etag)` (authenticated) | B3 | `get_markets.json` |
| `api.get_asset(p_instrument_id, p_range '3M'\|'1Y'\|'5Y', p_etag)` (authenticated; 5Y = monthly candles ≤ 60, #8; `my_position` = weighted-average cost from `core.trades`, splits from `core.corporate_actions`) | B3 | `get_asset.json` |
| `api.search_instruments(p_q)` (authenticated; ≤ 20; FX/peg rows excluded) | B3 | `search_instruments.json` |
| `api.get_home(p_etag)` (authenticated; §2.2 + BACKEND_NEEDS #1-#5; `networth` is **live** — balances, today's quotes and rates — while `spark_30d`, `change_day/month` come from `analytics.networth_daily`; `networth.series_as_of` = last batch day; `market_strip` = SPY, XAU, COCOA, BTC, EURXOF; `budget` null when no budget) | B4 | `get_home.json` |
| `api.get_portfolio(p_etag)` (positions with weighted-average cost and today's price, real estate at last valuation, debts with `lender` #7, `allocation{class,currency,country}` over positions + real estate, `totals`) | B4 | `get_portfolio.json` |
| `api.upsert_debt(p_client_id, p_id, p_name, p_currency, p_principal_minor, p_balance_minor, p_lender?, p_annual_rate_bp?, p_monthly_payment_minor?, p_start_date?, p_end_date?, p_base_version?)` → `{status: applied\|conflict, id, row_version}` (idempotent by client id; #7) | B4 | `upsert_debt.request.json` |
| `api.get_risk(p_etag)` (§2.7 from the nightly batch; adds `status: ok\|pending`, `betas[]` per instrument; `drawdown` ≤ 260 points, evenly thinned; `concentration` computed live so a threshold change applies at once) | B4 | `get_risk.json` |
| `api.set_concentration_threshold(p_pct 5..100)` → `{status, threshold_pct, concentration}` | B4 | — |
| `api.get_performance(p_period '1M'\|'YTD'\|'1Y'\|'ITD', p_etag)` (§2.8; `status: ok\|insufficient\|pending`) | B4 | `get_performance.json` |
| `api.get_performance_custom(p_from, p_to)` → `{as_of, data}` (same `data` shape, `period: 'custom'`; ≤ 731 days, `p_to` ≤ today, capped to the last batch day; 20/user/hour; computed in SQL by `core.performance_between`, parity with the batch ≤ 2e-6) | B4 | `get_performance_custom.json` |
| `ops.dispatch_batch()` (pg_cron `gp-batch` every 5 min; GitHub `workflow_dispatch` with the Vault PAT; replaces the planned Edge `dispatch-batch`) | B4 | — |
| Edge `market-refresh` (cron secret) `{kind: quotes\|crypto\|fx}` → `{kind, updated, errors}` | B3 | — |
| Edge `market-eod` (cron secret) `{kind: bars\|fred\|ecb, limit?}` → `{kind, instruments?, rows, errors}` | B3 | — |
| Service-role RPCs behind them: `market_targets(kind, limit)`, `market_quota_take(vendor, credits)`, `market_mark`, `market_vendor_error`, `market_upsert_quotes`, `market_upsert_bars`, `market_upsert_fx_daily`, `market_job_log`; reports `market_report(days)` (quota use, job gaps, quote ages, bar coverage) and `market_split_check(years, pct)` (G5) | B3 | — |
| Edge `account-demo-start` `{persona, lang?, country?}` (anonymous caller only; `{warmup:true}` → `{warm:true}` without auth, sent by the app during the guided tour) → `{user_id, persona, accounts_count, transactions_count, trades_skipped, ms}`; 5 starts/IP/hour | B2 | `account_demo_start(.request).json` |
| Edge `account-demo-reset` `{}` → same as start (deletes the caller's demo data, keeps devices/consents/questionnaire/card, re-clones the persona; 5/hour) | B2 | `account_demo_start.json` |
| Edge `account-demo-cleanup` (cron secret) `{days?}` → `{deleted, days}`; pg_cron runs `api.demo_cleanup()` daily 03:07 UTC | B2 | — |
| Edge `provider-link-start` `{institution, scopes?, options?{new_wallet}}` → `{link_id, consent{institution, institution_name, scopes, history_days, simulated}}` | B2 | `provider_link_start(.request).json` |
| Edge `provider-link-complete` `{link_id, approve}` → `{status: active|revoked, new_count, accounts[{id, kind, display_name, institution, currency, balance}]}` (first full sync done before answering) | B2 | `provider_link_complete(.request).json` |
| Edge `provider-sync` `{account_ids?}` → `{new_count, balances[{account_id, balance}]}` | B2 | `provider_sync(.request).json` |
| Edge `provider-tick` (cron secret, from `sim.cron_tick` via pg_net every minute) `{link_ids?}` → `{links, failed, inserted}` | B2 | — |
| Edge `ingest` (cron secret; module `_shared/ingest.ts` in-process) `{user_id, account_id, entries: ProviderEntry[]}` → `{inserted, updated, categorised, uncategorised, scored, alerts, transaction_ids}` (scored/alerts = 0 until B5) | B2 | `ingest.json`, `provider_entry.json`, `provider_security_event.json` |
| Service-role RPCs behind the adapter: `provider_link_get`, `provider_user_links`, `provider_accounts_upsert`, `provider_ingest`, `provider_ingest_security`, `provider_set_balances`, `provider_link_revoke`; simulated bank `sim_link_start`, `sim_link_complete`, `sim_list_entries` (newest first, cursor `<offset>:<seq>`), `sim_balances`, `sim_security_events`, `sim_revoke`, `sim_tick_collect`, `sim_tick_ack`; `demo_start`, `demo_reset`, `demo_cleanup`, `cron_secret_ok` | B2 | — |
| `api.list_alerts(p_status 'open'\|'all', p_cursor)` → `{items[alert_item], next_cursor}` (20 per page, cursor `<created_at>\|<id>`) | B5 | `list_alerts.json` |
| `api.get_alert(p_id)` → alert item + `score_breakdown` + `timeline` | B5 | `get_alert.json` |
| `api.answer_alert(p_client_id, p_alert_id, p_answer 'me'\|'not_me', p_device_id?)` (§7.5: "me" adds the payee to `core.known_payees` and raises z0 by 0.10 for the category, bounded and logged) | B5 | `answer_alert.request.json`, `answer_alert.json` |
| `api.analyst_queue(p_status 'pending'\|'decided'\|'all', p_cursor)` (#9; 50 per page) | B5 | `analyst_queue.json` |
| `api.analyst_alert(p_alert_id)` (#10; opening an `escalated` alert sets `in_review`) | B5 | `analyst_alert.json` |
| `api.analyst_decide(p_alert_id, p_decision 'legit'\|'fraud', p_comment?)` → `{status, param_changes[]}` (feedback tunes per-user/category params, bounded, `ops.param_changes`; notifies the user) | B5 | — |
| `api.scoring_params()` → `{bands, params[], user_overrides, rules[] (with sources), changes[≤ 100]}`; `api.reset_params(p_scope 'global'\|'users'\|'all')` | B5 | — |
| B9.4: `api.scoring_params()` adds `rules_version`, `model {version, trained_at}` and per change `by` (analyst `user_ref`, `'simulated'` for the simulated analyst, null for batch) + `simulated`; `api.ops_series(p_days int = 14)` (analyst, aal2) → `[{day, alerts {info, ask, bank}, push_p95_ms, score_p95_ms}]`, one row per UTC day, 2-60 days (Ops tab G1 line) | B9.4 | — |
| `api.ops_metrics()` → `{push_latency_ms_24h, ingest_to_alert_ms_24h, score_latency_ms_24h, alerts_24h, groq_backlog, groq_uncategorised_all, last_batch, quotas_today, model, model_eval, funnel_7d, as_of}` | B5 | — |
| Edge `notify` (cron secret) `{push_id}` → reads `api.notify_get`, sends the N data message through the **Expo push service** (B8.6: data-only, `priority` high for security and cancels, `ttl` 30 min security / 1 day others; optional `EXPO_ACCESS_TOKEN`), records `api.notify_done` with status `sent` / `failed` / `no_token` / `skipped_demo`; `DeviceNotRegistered` tokens → `api.notify_drop_tokens` | B5 / B8.6 | `notify_payload.json` |
| Edge `categorise-llm` (cron secret, pg_cron `gp-categorise-llm` */5 → `ops.cron_llm`) → `{labels, updated}`; service-role RPCs `llm_backlog(p_limit ≤ 40)`, `llm_apply(p_items)`, `llm_job(...)`; pseudonymised labels (§9.4), consent `ai_categorisation` (demo personas count as consenting) | B5 | — |
| Batch: `analytics.refresh_learning(user)`, `analytics.refresh_behaviour(user)` (nightly, `scoring_step.py`), Isolation Forest training (Sunday), G7 evaluation (nightly → `ops.model_eval`); pg_cron `gp-alerts` (every minute: reminders, escalation, simulated analyst, held notifications), `gp-rule-tuning` (Mon 04:17) | B5 | — |
| `api.sync_transactions(p_cursor, p_limit ≤ 500, default 200)` → `{items[§2.3 row + account_id, row_version, updated_at, amount_ref, alert_id], next_cursor '<updated_at>\|<id>', has_more, ref_currency}` (keyset ascending by `(updated_at, id)` for first and incremental syncs; rows booked in the last 24 months; bad cursor → `INVALID sync.bad_cursor`) | B6 | — |
| `api.save_questionnaire(p_section 'income'\|'goals'\|'risk'\|'habits', p_answers object ≤ 4 KB, p_version ≥ 1)` → `{ok, risk_profile?}` (risk: `r1..r5` each 1-5 → `profiles.risk_profile` = rounded mean; upsert per section) | B6 | `questionnaire.json` |
| `api.update_settings(p_client_id, p_settings)` → `{status: applied, row_version}` (idempotent by client id; keys `ref_currency, language, country, timezone, hide_amounts_in_push, data_saver, lock_delay_s, notif_prefs` (merged), `first_name`; other key → `INVALID settings.invalid`; writes a `settings_changed` security event) | B6 | — |
| `api.record_security_event(p_type, p_details ≤ 1 KB, p_device_id?)` → `{ok}` (whitelist `pin_failed, settings_changed, device_security_changed, sign_out`; 30/user/hour) | B6 | — |
| `api.apply_mutations(p_items[≤ 20 {client_id, rpc, args}])` → `{results[{client_id, status: applied\|duplicate\|conflict\|rejected, result? (applied/duplicate), current? (conflict), reason_key? (rejected)}]}` (each item in its own sub-transaction; B6 rpcs: `update_settings {settings}`, `upsert_debt {id, name, …, base_version}`, `save_questionnaire {section, answers, version}`, `record_consents {items[{kind, granted, text_version}]}` (B6.4: consents given offline, idempotent per client_id); B7/B8 add theirs) | B6 | — |
| `api.bootstrap` additions (B6): `profile.first_name`, `notif_prefs`, `row_version`, `questionnaire{<section>: {version}}` | B6 | `bootstrap.json` |
| B7.4: `api.get_transaction(p_id)` → §2.3 detail (+ `id, account_id, status, cdt_dbt_ind, amount, amount_ref, booking_ts, label, alert_id, row_version`; masked IBAN `FR76 •••• 1234`, msisdn `+221 ••• •• 67`; `score` null when not scored; `similar_count` = other non-rejected rows with the same folded payee/label and another category); `api.get_categories(p_etag)` → `{tree[ref + user, names in the profile language], rules[the user's own: user + ai]}`; `api.set_category(p_client_id, p_tx_id, p_category_id, p_base_version?, p_similar_ids uuid[], p_create_rule, p_rule jsonb)` → `{status: applied\|conflict, updated_count, rule_id, row_version}` (similar ids re-checked server-side: same `core.similar_key`, not rejected); `api.upsert_rule(p_client_id, p_id, p_field, p_type, p_pattern, p_category_id)`, `api.delete_rule(p_client_id, p_id)`, `api.upsert_category(p_client_id, p_id, p_parent_id, p_name, p_badge?, p_hidden?, p_move_to?)` → `{status: applied, …}` (all idempotent by client id; also routed by `apply_mutations`, §2.11); `api.get_spending(p_month 'YYYY-MM' = current local month, p_etag)` (§2.6 definitions + `month, closed, ops, spent, income, fixed, prev_spent, income_sources, ref_currency`; percents ×100, 4 decimals; bad month → `INVALID spending.bad_month`); `api.get_flows(p_month, p_etag)` → `{month, income, spent, overspend, nodes[{id, kind: hub\|income\|category\|others\|savings, label_key?}], links[{source, target, value}]}` (node ids as the app's `buildFlows`: `hub`, category ids, `__otherIncome`, `__fromSavings`, `__others`, `__savings`) | B7.4 | — |


Notes (B2):
- **Auth in user-facing functions**: `verify_jwt = false`; each function checks the bearer token itself with `GET /auth/v1/user` (works with legacy and new JWT keys). Errors use the §1 body, plus `UNAUTHORIZED` 401.
- **Server-to-server**: header `x-gp-cron` = Vault secret `gp_cron_secret` (generated in the database by migration 20261125000300, never in the repo). `ops.app_config` key `functions` `{url}` is set by `deploy-dev.yml`.
- **Categorisation at ingest**: user rules (`core.cat_rules.user_id` = the user) always win, then global keyword rules (49 seeded, `source='keyword'`), then priority. `match_field='remittance'` matches `core.norm_text(remittance_info || ' ' || cp_name)` (lower case, accents folded). Unmatched rows stay `category_source='none'` for `categorise-llm`.
- **`cp_key`** (features, user rules): `m:<msisdn>` | `i:<IBAN>` | `n:<normalised name>` | `op:<momo op>` | `x:<label>`.

Notes (B3):
- **Scheduler**: one pg_cron job `gp-market` (every minute) → `mkt.cron_market()` → pg_net → Edge with `x-gp-cron`.
  Quotes `:00/:15/:30/:45` while a US exchange is open (+20 min grace), crypto every 10 min, FX + gold spot hourly at `:05`
  (FX market open), daily bars every odd minute while any is due (≤ 8 symbols per call = Twelve Data's per-minute
  limit; the same path does the 5-year backfill of a new instrument), FRED when due (≈ daily), ECB (Frankfurter)
  weekdays after 15:30 UTC. Every vendor call first takes credits with `market_quota_take` (per-minute hard limit,
  daily/monthly capped at 50 % — `ops.app_config.market_quotas`); a vendor error keeps the stale value and backs the
  job key off (`mkt.fetch_state`; 429 → Retry-After, "not on your plan" → 7 days).
- **Only complete daily bars are stored** (`d <= mkt.expected_bar_date(id)`): Twelve Data also returns the live bar.
- Quote vendor vs history vendor: `mkt.instruments.vendor/vendor_symbol` (live) and `hist_vendor/hist_symbol` (daily
  bars). Crypto history comes from Twelve Data (CoinGecko Demo stops at 365 days).

Notes (B4):
- **Units**: risk figures are fractions (`0.0178` = 1.78 %); VaR/CVaR/vol positive = loss/volatility of the included
  value; `max_drawdown` ≤ 0; `value_ref` = the figure in minor units of the reference currency (VaR × value of the
  instruments included). `twr` is annualised only when `annualised` (period ≥ 365 days); `irr` is an annual rate when
  `annualised`, else the period rate. Attribution: `contribution` = Σ_t w·r (arithmetic, sums to Σ_t r_portfolio,
  not to the chained TWR); `currency_effect` = Σ_t w·(r_ref − r_local).
- **Method keys** (`method_key`, i18n): `risk.method.vol_hist`, `risk.method.beta_own_benchmark`,
  `risk.method.var_hist`, `risk.method.cvar_hist`, `risk.method.var_sqrt21`, `risk.method.cvar_sqrt21`,
  `risk.method.var_overlap21`, `risk.method.drawdown_own`; excluded: `real_estate | monthly_price | insufficient_history`.
- **Concentration alert** (nightly batch, `core.alerts` kind `concentration`, band `info`, status `open`, one per asset
  per 30 days): `reasons = [{code: 'concentration_breach', params: {asset (display name), asset_key, share (%), threshold (%)}}]`
  — copy `concentration.yours` / banner `concentration`. Push via `notify` is B5's (#6).
- **Recompute**: inserts/updates/deletes on `core.trades`, `core.real_estate_valuations`, `core.debts`, `core.accounts`
  queue the user (`ops.recompute_queue`); `ops.dispatch_batch` sends ≤ 50 queued users to `batch-user.yml`, and its
  15-min `schedule` processes the queue too (backup).

Notes (B5):
- **Scoring runs in SQL** inside the ingest transaction (`core.score_transaction`, called by `core.ingest_entries` for
  new booked debits of the last 30 min, both tick paths) — not in a TS module as planned (ARCHITECTURE §7). The
  Isolation Forest is trained in Python (`batch/goldenpiece/ml/iforest.py`, Sunday) and exported to
  `ops.iforest_trees`; `core.iforest_raw` evaluates it in SQL (parity with sklearn ≤ 1e-9, pgTAP `iforest_parity`).
- **Reason codes** (`reasons[].code`, i18n keys in `design/copy`): `AMOUNT_VS_PAYEE`, `AMOUNT_VS_CATEGORY`,
  `DAILY_OUTFLOW` (the three form one "amount" group — only the strongest is kept), `NEW_PAYEE`, `UNUSUAL_HOUR`,
  `VELOCITY`, `UNUSUAL_COMBINATION` (Isolation Forest), `R1`-`R6` (fraud rules, `ref.fraud_rules`), and for
  non-scoring alerts `concentration_breach`, `learning_done`. Bumps: `no_lock`, `weak_biometric`, `new_device`,
  `amount_large`. Bands: `ask` ≥ 40, `bank` ≥ 70 (fixed; tuning moves only the parameters below them).
- **Alert statuses**: `open` (info alerts), `awaiting_user` (ask band) → `confirmed_by_user` | `escalated` ("not me"; an
  unanswered alert gets one reminder at +15 min and stays `awaiting_user`) → `in_review` (analyst opened it) → `decided_legit` | `decided_fraud`;
  bank band starts `escalated`. Escalated demo-persona alerts are decided by the simulated analyst after 10 min
  (`decided.simulated = true`).
- **Notification types** (`ops.push_log.type`, payload `type`, design N): `confirm`, `alerted`, `legit`, `fraud`,
  `conc`, `learning` (silent), `budget80`, `budget100`, `reminder` (the unanswered `confirm`, once). Channels `security` (never
  limited), `markets`, `budgets` (switch in `profiles.notif_prefs`, 1/day, held 22:00-07:00 local, sent at 07:00).
- **Groq**: model `GROQ_MODEL` (default `llama-3.1-8b-instant`); when Groq answers 404 (model retired) the function
  lists `/models` and switches to the first available of a preference list (B5 part 2: the default had been retired).
