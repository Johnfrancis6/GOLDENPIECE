import { arrowPlace } from '../src/screens/spending/Bars';
import { inSentence, signedPct } from '../src/screens/spending/Pieces';

describe('G3 previous-month arrow (g3-bars §3)', () => {
  const k = 1; // 1 dp per franc for readability
  it('inside the bar, centred on the previous value, pulled back from the rounded end', () => {
    expect(arrowPlace(100, 50, k)).toEqual({ cx: 50, inside: true });
    expect(arrowPlace(100, 98, k)).toEqual({ cx: 91, inside: true }); // ≤ bar end − 9
    expect(arrowPlace(100, 100, k)).toEqual({ cx: 91, inside: true }); // equal months → at the bar end
  });
  it('past the bar when the previous month was higher, ≥ bar end + 7', () => {
    expect(arrowPlace(100, 150, k)).toEqual({ cx: 150, inside: false });
    expect(arrowPlace(100, 103, k)).toEqual({ cx: 107, inside: false });
  });
  it('no arrow without a previous amount', () => {
    expect(arrowPlace(100, 0, k)).toBeNull();
  });
});

describe('copy helpers', () => {
  it('whole signed percent for spending changes', () => {
    expect(signedPct(14.56, 'fr')).toBe('+15 %');
    expect(signedPct(-12.04, 'en')).toBe('−12%');
    expect(signedPct(0.3, 'fr')).toBe('0 %');
  });
  it('FR articles for default categories, user names as they are', () => {
    expect(inSentence('housing', 'Logement', 'fr')).toBe('le logement');
    expect(inSentence('education', 'Éducation', 'fr')).toBe("l'éducation");
    expect(inSentence('u-1', 'Animaux', 'fr')).toBe('Animaux');
    expect(inSentence('groceries', 'Groceries', 'en')).toBe('groceries');
  });
});
