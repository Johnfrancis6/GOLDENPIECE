/** Placements tab: S4 frame, P1 Portefeuille (B8.1), P7 Marchés (B7.6); Risque, Performance come later in B8. */
import { useState } from 'react';
import { router } from 'expo-router';
import { useApp } from '../../state/app';
import { useData } from '../../state/data';
import { useMarkets } from '../../state/markets';
import { usePortfolio } from '../../state/portfolio';
import { useT } from '../../i18n';
import { countryByIso } from '../../lib/countries';
import { PlacementsScreen, type PSection } from '../../screens/placements/PlacementsScreen';
import { useTabScrollRef } from '../../ui/TabBar';

// remembered for the session (S4 §1); opens on Portefeuille (S4 order).
let lastSection: PSection = 'portfolio';

export default function PlacementsTab() {
  const { st, amountsHidden, toggleAmounts } = useApp();
  const d = useData();
  const t = useT();
  const ref = useTabScrollRef('placements');
  const [section, setSectionState] = useState<PSection>(lastSection);
  const setSection = (s: PSection) => { lastSection = s; setSectionState(s); };
  const mk = useMarkets(section === 'markets');
  const pf = usePortfolio(section === 'portfolio');
  const [pulling, setPulling] = useState(false);
  const tz = d.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const onPull = async () => {
    setPulling(true);
    try { await Promise.all([section === 'portfolio' ? pf.reload() : mk.reload(), d.refresh()]); } finally { setPulling(false); }
  };
  const soon = (title: string) => router.push({ pathname: '/soon', params: { title } });
  const sec = section === 'markets' ? mk : section === 'portfolio' ? pf : null;
  const state = d.state !== 'fresh' ? d.state : sec && sec.data ? sec.state : 'fresh';
  return (
    <PlacementsScreen section={section} onSection={setSection} markets={mk.data} marketsLoading={mk.loading}
      state={state} fetchedAt={sec?.fetchedAt ?? d.fetchedAt} tz={tz} now={d.now}
      hidden={amountsHidden} onEye={() => void toggleAmounts()}
      onRetry={() => { void (section === 'portfolio' ? pf.reload() : mk.reload()); void d.refresh(); }} scrollRef={ref}
      onAdd={(k) => soon(t(`S4.add.${k}`))} onQuote={(q) => soon(q.name)}
      portfolio={pf.data} portfolioLoading={pf.loading}
      onPosition={(x) => soon(x.name)} onRealEstate={(x) => soon(x.name)} onDebt={(x) => soon(x.name)}
      onPull={() => void onPull()} pulling={pulling} />
  );
}
