/** /asset/<instrument id>: S4 P6 asset detail (B8.2), opened from P1 positions and P7 quotes. */
import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useApp } from '../../state/app';
import { useSharedData } from '../../state/data';
import { useAsset } from '../../state/asset';
import { countryByIso } from '../../lib/countries';
import type { Range } from '../../lib/asset';
import { AssetDetail } from '../../screens/placements/AssetDetail';

// range remembered for the session (like the S4 pills)
let lastRange: Range = '1Y';

export default function AssetRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { st, amountsHidden } = useApp();
  const d = useSharedData();
  const [range, setRangeState] = useState<Range>(lastRange);
  const setRange = (r: Range) => { lastRange = r; setRangeState(r); };
  const a = useAsset(id, range);
  const [pulling, setPulling] = useState(false);
  const [opened] = useState(() => Date.now());
  const tz = d?.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar';
  const back = () => (router.canGoBack() ? router.back() : router.replace('/placements'));
  return (
    <AssetDetail id={id} asset={a.data} loading={a.loading} range={range} onRange={setRange} state={a.state} fetchedAt={a.fetchedAt}
      tz={tz} now={d?.now ?? opened} hidden={amountsHidden} onBack={back} onRetry={() => void a.reload()}
      onTrade={(side) => router.push({ pathname: '/trade/new', params: { instrument: id, ...(side ? { side } : {}) } })}
      onPull={async () => { setPulling(true); try { await a.reload(); } finally { setPulling(false); } }} pulling={pulling} />
  );
}
