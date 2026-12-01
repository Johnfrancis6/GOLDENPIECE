/** C10 Dialog (components/feedback.md §2): centred card over the scrim, title, body, Annuler + action in a row.
 * `typed` = the typed-delete variant: the action stays disabled until the exact word is typed (case-insensitive). */
import { useEffect, useState } from 'react';
import { Animated, Modal, Pressable, View } from 'react-native';
import { T, resolve, useTheme } from '../theme';
import { useT } from '../i18n';
import { EASE, ND, Txt, useReducedMotion } from './base';
import { Button } from './Button';
import { Input } from './Input';
import { typedMatches } from '../lib/settings';

const D = T.component.dialog;

export function Dialog({ open, title, text, action, destructive, onAction, onClose, typed, busy }: {
  open: boolean; title: string; text?: string; action: string; destructive?: boolean; onAction: () => void; onClose: () => void;
  typed?: { label: string; word: string }; busy?: boolean;
}) {
  const { scheme } = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const [v] = useState(() => new Animated.Value(0));
  const [word, setWord] = useState('');
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) { setWasOpen(open); setWord(''); } // each opening starts with an empty field
  const typedOk = !typed || typedMatches(word, typed.word);
  useEffect(() => {
    if (!open) return;
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration: reduced ? T.motion.reducedMotion.fadesMaxMs : T.motion.duration.quick, easing: EASE.enter, useNativeDriver: ND }).start();
  }, [open, reduced, v]);
  const scale = reduced ? 1 : v.interpolate({ inputRange: [0, 1], outputRange: D.enterScale });
  return (
    <Modal visible={open} transparent statusBarTranslucent animationType="none" onRequestClose={onClose}>
      <Animated.View style={{ flex: 1, justifyContent: 'center', padding: D.margin, backgroundColor: resolve(D.scrim, scheme), opacity: v }}>
        <Pressable accessibilityLabel={t('close')} onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
        <Animated.View accessibilityViewIsModal style={{ alignSelf: 'center', width: '100%', maxWidth: T.layout.maxContentWidth, borderRadius: D.radius,
          paddingTop: D.padding[0], paddingHorizontal: D.padding[1], paddingBottom: D.padding[2], backgroundColor: D[scheme].fill, transform: [{ scale }] }}>
          <Txt spec={D.title} accessibilityRole="header">{title}</Txt>
          {text ? <Txt v="body" tone="secondary" style={{ marginTop: 8 }}>{text}</Txt> : null}
          {typed ? (
            <View style={{ marginTop: 16 }}>
              <Input label={typed.label} onSheet value={word} onChangeText={setWord} autoCapitalize="characters" autoCorrect={false}
                autoComplete="off" testID="dialog-typed" />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 24 }}>
            <View style={{ flex: 1 }}><Button label={t('cancel')} variant="secondary" block onPress={onClose} /></View>
            <View style={{ flex: 1 }}>
              <Button label={action} variant={destructive ? 'destructiveConfirm' : 'primary'} block onPress={onAction}
                disabled={!typedOk} loading={busy} />
            </View>
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

