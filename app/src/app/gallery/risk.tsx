/**
 * Dev gallery for S4 P8 Risque + P9 Performance (B8.4): fixtures built from
 * dev payloads (`get_risk`, `get_performance`) with fictitious names, 360 × 800.
 * Query: s=risk|performance, v=ok|loading|failed|empty|pending|insufficient|nobreach|realestate|custom|customLoading|rate|irrNa|hidden
 *  + help=<metric|twr|irr|contribution|fx> method=1 var=1 threshold=<text> table=1 scrub=<i> axis=class|currency|country
 *  + level=class menu=1 sheet=1 offline=1 + GalleryFrame overrides.
 */
import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { PlacementsScreen, type PSection } from '../../screens/placements/PlacementsScreen';
import type { ExpAxis, Metric, Performance, Period, Risk } from '../../lib/risk';
import riskFx from '../../dev/risk.fixture.json';
import perfFx from '../../dev/performance.fixture.json';

const noop = () => {};
const NOW = Date.UTC(2026, 11, 1, 9, 30);

function risk(v: string): Risk | null {
  const base = riskFx as unknown as Risk;
  if (v === 'loading' || v === 'failed') return null;
  if (v === 'empty') return { ...base, figures: [], drawdown: [], excluded: [], exposures: null, concentration: { threshold_pct: 20, breaches: [] } };
  if (v === 'realestate') return { ...base, figures: base.figures.map((f) => ({ ...f, status: 'insufficient', value: null, value_ref: null, n_obs: 0 })), drawdown: [], concentration: { threshold_pct: 20, breaches: [] } };
  if (v === 'pending') return { ...base, status: 'pending', figures: [], drawdown: [] };
  if (v === 'insufficient') {
    return { ...base, figures: base.figures.map((f) => (f.metric === 'beta' || f.metric.startsWith('var') || f.metric.startsWith('cvar') ? { ...f, status: 'insufficient', value: null, value_ref: null, n_obs: 23 } : f)) };
  }
  if (v === 'nobreach') return { ...base, concentration: { threshold_pct: 30, breaches: [] } };
  if (v === 'many') return { ...base, concentration: { threshold_pct: 10, breaches: [{ key: 'SNTS', name: 'Sonatel', share: 0.2312, value_ref: 2040000 }, { key: 'SPY', name: 'Fonds S&P 500', share: 0.18, value_ref: 1590000 }] } };
  return base;
}

function perf(v: string, period: Period): Performance | null {
  const base = perfFx as unknown as Performance;
  if (v === 'loading' || v === 'failed' || v === 'customLoading' || v === 'rate') return null;
  if (v === 'empty') return { ...base, period: 'ITD', status: 'insufficient', twr: null, irr: null, contributions: { instrument: [], class: [] }, currency_effect_total: null };
  if (v === 'insufficient') return { ...base, period: '1M', status: 'insufficient', twr: null, irr: null, contributions: { instrument: [], class: [] }, currency_effect_total: null };
  if (v === 'irrNa') return { ...base, irr: null };
  if (v === 'loss') {
    return { ...base, twr: -0.032, irr: -0.041, currency_effect_total: -0.012,
      contributions: { ...base.contributions, instrument: base.contributions.instrument.map((x) => ({ ...x, contribution: (x.contribution ?? 0) - 0.02 })) } };
  }
  if (period === 'custom') return { ...base, period: 'custom', start: '2026-06-01', end: '2026-11-30', twr: 0.031, irr: 0.028 };
  return base;
}

export default function RiskGallery() {
  const q = useLocalSearchParams<Record<string, string>>();
  const v = q.v ?? 'ok';
  const [section, setSection] = useState<PSection>(q.s === 'performance' ? 'performance' : 'risk');
  const custom = v === 'custom' || v === 'customLoading' || v === 'rate';
  const [period, setPeriod] = useState<Period>(custom ? 'custom' : 'YTD');
  return (
    <PlacementsScreen section={section} onSection={setSection} markets={null} marketsLoading={false}
      risk={risk(v)} riskLoading={v === 'loading'} onSetThreshold={async () => 'offline'}
      riskInitial={{ help: q.help as Metric | undefined, method: q.method === '1', varSheet: q.var === '1', threshold: q.threshold,
        table: q.table === '1', scrub: q.scrub ? Number(q.scrub) : undefined, axis: q.axis as ExpAxis | undefined }}
      perf={perf(v, period)} perfLoading={v === 'loading'} period={period}
      custom={custom ? { from: '2026-06-01', to: '2026-11-30' } : null}
      customState={v === 'customLoading' ? 'loading' : v === 'rate' ? 'rateLimited' : custom ? 'ok' : 'idle'} onPeriod={(p) => setPeriod(p)}
      perfInitial={{ help: q.help as 'twr' | undefined, level: q.level === 'class' ? 'class' : undefined, table: q.table === '1', customSheet: q.sheet === '1', menu: q.menu === '1' }}
      refCurrency="XOF" today="2026-12-01"
      state={q.offline === '1' ? 'offline' : 'fresh'} fetchedAt={NOW - 2 * 60_000} tz="Africa/Abidjan"
      now={NOW} hidden={v === 'hidden'}
      onEye={noop} onRetry={noop} onAdd={noop} onQuote={noop} />
  );
}
