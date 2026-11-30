/** Placements tab: S4 frame + P7 Marchés (B7.6); Portefeuille, Risque, Performance come in B8. */
import { useState } from 'react';
import { router } from 'expo-router';
import { useApp } from '../../state/app';
import { useData } from '../../state/data';
import { useMarkets } from '../../state/markets';
import { useT } from '../../i18n';
import { countryByIso } from '../../lib/countries';
import { PlacementsScreen, type PSection } from '../../screens/placements/PlacementsScreen';
import { useTabScrollRef } from '../../ui/TabBar';

// remembered for the session (S4 §1). Starts on Marchés until B8 builds Portefeuille.
let lastSection: PSection = 'markets';

export default function PlacementsTab() {
  const { st, amountsHidden, toggleAmounts } = useApp();
  const d = useData();
  const t = useT();
  const ref = useTabScrollRef('placements');
  const [section, setSectionState] = useState<PSection>(lastSection);
  const setSection = (s: PSection) => { lastSection = s; setSectionState(s); };
  const mk = useMarkets(section === 'markets');
  const [pulling, setPulling] = useState(false);
  const tz = d.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const onPull = async () => {
    setPulling(true);
    try { await Promise.all([mk.reload(), d.refresh()]); } finally { setPulling(false); }
  };
  const soon = (title: string) => router.push({ pathname: '/soon', params: { title } });
  const state = d.state !== 'fresh' ? d.state : section === 'markets' && mk.data ? mk.state : 'fresh';
  return (
    <PlacementsScreen section={section} onSection={setSection} markets={mk.data} marketsLoading={mk.loading}
      state={state} fetchedAt={section === 'markets' ? mk.fetchedAt ?? d.fetchedAt : d.fetchedAt} tz={tz} now={d.now}
      hidden={amountsHidden} onEye={() => void toggleAmounts()}
      onRetry={() => { void mk.reload(); void d.refresh(); }} scrollRef={ref}
      onAdd={(k) => soon(t(`S4.add.${k}`))} onQuote={(q) => soon(q.name)}
      onPull={() => void onPull()} pulling={pulling} />
  );
}
