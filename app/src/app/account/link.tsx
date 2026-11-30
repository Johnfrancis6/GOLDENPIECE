/** O15a — B21 institution picker (blocks/b21-institution-picker.md). Tap = next step at once. */
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T, useTheme } from '../../theme';
import { Icon, Input, InstitutionBadge, ListCard, ListRow, SkeletonRow, Tag, TopBar, Txt } from '../../ui';
import { useT } from '../../i18n';
import { useApp } from '../../state/app';
import { useSharedData } from '../../state/data';
import {
  DEMO_BANK, SEARCH_ABOVE, institutionCount, institutionsFor, linkedAccount, searchInstitutions, type Institution,
} from '../../lib/accounts';

const BI = T.block.institutionPicker;
const M = T.layout.screenMargin;

export default function LinkPicker() {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { st } = useApp();
  const d = useSharedData();
  const [q, setQ] = useState('');
  const country = d?.boot?.profile.country ?? st.country ?? 'SN';
  const lists = useMemo(() => institutionsFor(country), [country]);
  const accounts = d?.home?.accounts ?? [];
  const results = q.trim() ? searchInstitutions(lists, q, t.lang) : null;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/accounts'));

  const pick = (x: Institution) => {
    const linked = linkedAccount(x.id, accounts);
    if (linked) { router.replace({ pathname: '/account/[id]', params: { id: linked.id } }); return; }
    router.push({ pathname: '/account/consent', params: { institution: x.id, name: x.name } });
  };

  const row = (x: Institution) => {
    const linked = linkedAccount(x.id, accounts);
    const type = x.kind === 'mobile_money' ? t('b21.type.mm') : t('b21.type.bank');
    const sub = linked ? t('b21.linked', { name: linked.display_name }) : type;
    return <ListRow key={x.id} title={x.name} subtitle={sub} minHeight={BI.row.minHeight}
      leading={<InstitutionBadge id={x.id} name={x.name} />} onPress={() => pick(x)} a11yLabel={`${x.name}, ${sub}`} />;
  };
  const other = <ListRow key="other" title={t('b21.other.title')} subtitle={t('b21.other.sub')} minHeight={BI.row.minHeight}
    leading={<InstitutionBadge name={t('b21.other.title')} generic />} onPress={() => pick(DEMO_BANK)} />;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <TopBar onBack={back} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: M, paddingBottom: insets.bottom + 32 }}>
        <Txt v="titleScreen" accessibilityRole="header" style={{ marginTop: 4 }}>{t('b21.title.link')}</Txt>
        <View style={{ marginTop: BI.simulation.gapTag }}><Tag label={t('b21.tag')} /></View>
        <Txt v="caption" tone="secondary" style={{ marginTop: BI.simulation.gapLine }}>{t('b21.line.link')}</Txt>
        {institutionCount(lists) > SEARCH_ABOVE ? (
          <View style={{ marginTop: BI.search.gap }}>
            <Input variant="search" value={q} onChangeText={setQ} placeholder={t('b21.search')} accessibilityLabel={t('b21.search')}
              autoCorrect={false} returnKeyType="search" />
          </View>
        ) : null}
        {!d?.home && d?.loading ? (
          <View style={{ marginTop: BI.group.gapAbove }}><ListCard><SkeletonRow /><SkeletonRow /><SkeletonRow /></ListCard></View>
        ) : results ? (
          <View style={{ marginTop: BI.group.gapAbove }}>
            {results.length ? <ListCard>{results.map(row)}</ListCard> : (
              <View style={{ alignItems: 'center', paddingVertical: 16, gap: 8 }}>
                <Icon name="search" size={24} color={c.text.secondary} />
                <Txt v="body" tone="secondary" align="center">{t('b21.empty', { q: q.trim() })}</Txt>
              </View>
            )}
            {!results.length ? <View style={{ marginTop: 8 }}><ListCard>{other}</ListCard></View> : null}
          </View>
        ) : (
          <>
            {lists.mobileMoney.length ? (
              <View style={{ marginTop: BI.group.gapAbove }}>
                <Txt spec={BI.group.heading} accessibilityRole="header" style={{ marginBottom: BI.group.gapBelow }}>{t('b21.group.mm')}</Txt>
                <ListCard>{lists.mobileMoney.map(row)}</ListCard>
              </View>
            ) : null}
            <View style={{ marginTop: BI.group.gapAbove }}>
              <Txt spec={BI.group.heading} accessibilityRole="header" style={{ marginBottom: BI.group.gapBelow }}>{t('b21.group.banks')}</Txt>
              <ListCard>{[...lists.banks.map(row), other]}</ListCard>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
