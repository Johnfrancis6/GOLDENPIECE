/** D4 route /categories: B22 list; "+ Créer une catégorie" → name + icon sheet. */
import { useState } from 'react';
import { router } from 'expo-router';
import { useT } from '../../i18n';
import { useToast } from '../../ui';
import { useCategoryData } from '../../state/categories';
import { CategoryList, NameSheet } from '../../screens/categories/Categories';

export default function CategoriesRoute() {
  const t = useT();
  const toast = useToast();
  const { data, store } = useCategoryData();
  const [create, setCreate] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  return (
    <>
      <CategoryList data={data} onBack={back} onOpen={(id) => router.push({ pathname: '/categories/[id]', params: { id } })} onCreate={() => setCreate(true)} />
      <NameSheet open={create} title={t('B22.newCat')} initial="" withBadge initialBadge="Autres" onClose={() => setCreate(false)}
        onSave={(name, badge) => {
          setCreate(false);
          if (!store) return;
          void store.upsertCategory({ parent_id: null, name, badge }).then((id) => {
            toast.show({ text: t('B22.saved') });
            router.push({ pathname: '/categories/[id]', params: { id } });
          });
        }} />
    </>
  );
}
