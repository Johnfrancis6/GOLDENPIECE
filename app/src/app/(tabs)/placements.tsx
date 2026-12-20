/** Placements tab: S4 frame, P1 Portefeuille (B8.1), P7 Marchés (B7.6), P8 Risque + P9 Performance (B8.4); rows open P6 / P4 / P5, `+` sheet opens P3 (B8.2) / P4 / P5 (B8.3). */
import { useCallback, useEffect, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/app';
import { useData } from '../../state/data';
import { useMarkets } from '../../state/markets';
import { usePortfolio } from '../../state/portfolio';
import { usePerformance, useRisk, type CustomRange } from '../../state/risk';
import { isoDay } from '../../lib/trade';
import type { Period } from '../../lib/risk';
import { countryByIso } from '../../lib/countries';
import { PlacementsScreen, type PSection } from '../../screens/placements/PlacementsScreen';
import { useTabScrollRef } from '../../ui/TabBar';

// remembered for the session (S4 §1); opens on Portefeuille (S4 order).
let lastSection: PSection = 'portfolio';
// P9 period remembered for the session (Année by default, C12)
let lastPeriod: { p: Period; custom: CustomRange | null } = { p: 'YTD', custom: null };

export default function PlacementsTab() {
  const { st, amountsHidden, toggleAmounts } = useApp();
  const d = useData();
  const ref = useTabScrollRef('placements');
  const [section, setSectionState] = useState<PSection>(lastSection);
  const setSection = (s: PSection) => { lastSection = s; setSectionState(s); };
  // B8.5: a concentration alert ("Voir la répartition") opens Risque directly
  const { section: asked } = useLocalSearchParams<{ section?: string }>();
  const [seenAsk, setSeenAsk] = useState<string | undefined>(undefined);
  if (asked !== seenAsk) {
    setSeenAsk(asked);
    if (asked === 'risk' || asked === 'portfolio' || asked === 'performance' || asked === 'markets') setSectionState(asked);
  }
  useEffect(() => { lastSection = section; }, [section]);
  useEffect(() => { if (asked) router.setParams({ section: undefined }); }, [asked]);
  const mk = useMarkets(section === 'markets');
  const pf = usePortfolio(section === 'portfolio');
  const rk = useRisk(section === 'risk');
  const [period, setPeriodState] = useState(lastPeriod);
  const setPeriod = (p: Period, custom?: CustomRange) => { lastPeriod = { p, custom: custom ?? (p === 'custom' ? period.custom : null) }; setPeriodState(lastPeriod); };
  const pfm = usePerformance(section === 'performance', period.p, period.custom);
  const [pulling, setPulling] = useState(false);
  const tz = d.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const cur = section === 'portfolio' ? pf : section === 'risk' ? rk : section === 'performance' ? pfm : mk;
  const onPull = async () => {
    setPulling(true);
    try { await Promise.all([cur.reload(), d.refresh()]); } finally { setPulling(false); }
  };
  const { readOutbox } = pf;
  // back from P3 / P4 / P5: an item queued offline shows "En attente" at once
  useFocusEffect(useCallback(() => { void readOutbox(); }, [readOutbox]));
  const asset = (id: string) => router.push({ pathname: '/asset/[id]', params: { id } });
  const realEstate = (id: string, retry?: string) => router.push({ pathname: '/realestate/[id]', params: retry ? { id, retry } : { id } });
  const debt = (id: string, retry?: string) => router.push({ pathname: '/debt/[id]', params: retry ? { id, retry } : { id } });
  const add = (k: 'trade' | 'realEstate' | 'debt') => (k === 'trade' ? router.push('/trade/new') : k === 'realEstate' ? realEstate('new') : debt('new'));
  // the refused outbox item reopens its own form, prefilled with the reason (B18 §2)
  const rj = pf.rejected;
  const openRejected = !rj ? undefined : rj.rpc === 'add_trade' ? () => router.push({ pathname: '/trade/new', params: { retry: rj.client_id } })
    : rj.rpc === 'upsert_debt' ? () => debt(rj.key ?? 'new', rj.client_id)
    : () => realEstate(rj.rpc === 'add_valuation' || pf.data?.real_estate.some((x) => x.id === rj.key) ? rj.key ?? 'new' : 'new', rj.client_id);
  const sec = cur;
  const state = d.state !== 'fresh' ? d.state : sec && sec.data ? sec.state : 'fresh';
  return (
    <PlacementsScreen section={section} onSection={setSection} markets={mk.data} marketsLoading={mk.loading}
      state={state} fetchedAt={sec?.fetchedAt ?? d.fetchedAt} tz={tz} now={d.now}
      hidden={amountsHidden} onEye={() => void toggleAmounts()}
      onRetry={() => { void cur.reload(); void d.refresh(); }} scrollRef={ref}
      onAdd={add} onQuote={(q) => asset(q.instrument_id)}
      portfolio={pf.data} portfolioLoading={pf.loading}
      onPosition={(x) => asset(x.instrument_id)} pendingTrades={pf.pendingRows}
      onRejectedTrade={openRejected}
      onRealEstate={(x) => realEstate(x.id)} onDebt={(x) => debt(x.id)}
      risk={rk.data} riskLoading={rk.loading} onSetThreshold={rk.setThreshold}
      perf={pfm.data} perfLoading={pfm.loading} period={period.p} custom={period.custom} customState={pfm.customState} onPeriod={setPeriod}
      refCurrency={d.boot?.profile.ref_currency ?? d.home?.ref_currency ?? pf.data?.ref_currency ?? 'XOF'} today={isoDay(new Date(d.now), tz)}
      onPull={() => void onPull()} pulling={pulling} />
  );
}
