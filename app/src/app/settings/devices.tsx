/** /settings/devices: B23 connected devices (B8.7). */
import { useState } from 'react';
import { router } from 'expo-router';
import { useApp } from '../../state/app';
import { useDevices } from '../../state/settings';
import { useSensitiveGate } from '../../state/gate';
import { useSharedData } from '../../state/data';
import { countryByIso } from '../../lib/countries';
import { DevicesScreen } from '../../screens/settings/DevicesScreen';

export default function DevicesRoute() {
  const { st, lang, reset } = useApp();
  const d = useSharedData();
  const l = useDevices();
  const gate = useSensitiveGate();
  const [now] = useState(() => new Date());
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'));
  return (
    <>
      <DevicesScreen devices={l.devices} loading={l.loading} failed={l.failed} lang={lang} now={now}
        tz={d?.boot?.profile.timezone ?? countryByIso(st.country)?.tz ?? 'Africa/Dakar'}
        onBack={back} onRetry={() => void l.reload()} confirm={gate.confirm}
        onRevoke={async (dev) => {
          const r = await l.revoke(dev);
          if (r === 'ok') { void d?.refresh(); if (dev.is_current) void reset(); }
          return r;
        }} />
      {gate.node}
    </>
  );
}
