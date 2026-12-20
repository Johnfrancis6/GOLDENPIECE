/**
 * Dev gallery for S4 P3 add trade (B8.2). Query: v=new|buy|sell|rejected|search|date, + GalleryFrame overrides.
 * "sell" starts with 7 parts of SPY to sell while 5 are held (tap Enregistrer for the error).
 */
import { useLocalSearchParams } from 'expo-router';
import { TradeForm, type TradeFormProps } from '../../screens/placements/TradeForm';
import type { Instrument } from '../../lib/trade';

const noop = () => {};
const SPY: Instrument = { id: 'SPY', name: 'S&P 500', class: 'etf', currency: 'USD', proxy_of: 'S&P 500' };
const RESULTS: Instrument[] = [
  SPY,
  { id: 'XAU', name: 'Or', class: 'commodity', currency: 'USD', proxy_of: null },
  { id: 'GLD', name: 'SPDR Gold Shares', class: 'etf', currency: 'USD', proxy_of: 'Or' },
  { id: 'BTC', name: 'Bitcoin', class: 'crypto', currency: 'USD', proxy_of: null },
  { id: 'AFK', name: 'VanEck Africa Index', class: 'etf', currency: 'USD', proxy_of: 'MVIS GDP Africa' },
];

function initial(v: string): TradeFormProps['initial'] {
  if (v === 'buy') return { side: 'buy', instrument: SPY, qtyText: '5', priceText: '733,02', feesText: '1,50', date: '2026-11-28' };
  if (v === 'sell') return { side: 'sell', instrument: SPY, qtyText: '7', priceText: '733,02' };
  if (v === 'rejected') return { side: 'sell', instrument: SPY, qtyText: '4', priceText: '690', date: '2026-03-02' };
  return {};
}

export default function TradeGallery() {
  const q = useLocalSearchParams<{ v?: string }>();
  const v = q.v ?? 'new';
  return (
    <TradeForm initial={initial(v)} reason={v === 'rejected' ? 'trade.sale_exceeds' : null} today="2026-11-30" refCurrency="XOF"
      holdingOf={(id) => (id === 'SPY' ? { qty: 5, currency: 'USD' } : null)}
      onSearch={async (s) => RESULTS.filter((x) => !s || `${x.id} ${x.name}`.toLowerCase().includes(s.toLowerCase()))}
      onSave={noop} onClose={noop} initialSheet={v === 'search' ? 'search' : v === 'date' ? 'date' : null} />
  );
}
