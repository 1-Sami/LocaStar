import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';

import { Sheet, SheetButton } from './sheet';

/*
 * "Sköter du platsen?" (mockup: the claim sheet on Place). Two questions: the
 * person's role, and how an admin can check it (owner's notes, 2026-12-25).
 *
 * Both go into the claim's notes, labelled, because that is the one column a
 * claim has; the database deletes them once an admin has answered (0189).
 */

type Props = {
  visible: boolean;
  isEvent: boolean;
  onClose: () => void;
  onSubmit: (notes: string) => Promise<void>;
};

export function ClaimSheet({ visible, isEvent, onClose, onSubmit }: Props) {
  const palette = usePalette();
  const { t } = useTranslation();
  const [role, setRole] = useState('');
  const [proof, setProof] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  const close = () => {
    onClose();
    setFailed(false);
  };

  const ready = role.trim().length > 0 && proof.trim().length > 0 && !sending;

  const submit = async () => {
    setSending(true);
    setFailed(false);
    try {
      // Labelled in English like the stored report reasons: the admin screens
      // read it, and it is deleted once answered.
      await onSubmit(`Role: ${role.trim()}\nHow to check: ${proof.trim()}`);
      setRole('');
      setProof('');
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  const field = [styles.field, { borderColor: palette.border, backgroundColor: palette.surfaceRaised, color: palette.text }];

  return (
    <Sheet visible={visible} onClose={close} title={isEvent ? t('redesign.claimThisEvent') : t('redesign.claimThisPlace')} form>
      <View style={{ gap: 14 }}>
        <Text style={[styles.body, { color: palette.textMuted }]}>
          {isEvent ? t('redesign.claimIntroEvent') : t('redesign.claimIntroPlace')}
        </Text>
        <View style={{ gap: 7 }}>
          <Text style={[styles.label, { color: palette.text }]}>{t('redesign.whatIsYourRole')}</Text>
          <TextInput
            value={role}
            onChangeText={setRole}
            placeholder={t('redesign.roleExample')}
            accessibilityLabel={t('redesign.whatIsYourRole')}
            placeholderTextColor={palette.textMuted}
            style={[field, { height: 52 }]}
          />
        </View>
        <View style={{ gap: 7 }}>
          <Text style={[styles.label, { color: palette.text }]}>{t('redesign.howCanWeCheck')}</Text>
          <TextInput
            value={proof}
            onChangeText={setProof}
            placeholder={t('redesign.proofExample')}
            accessibilityLabel={t('redesign.howCanWeCheck')}
            placeholderTextColor={palette.textMuted}
            multiline
            style={[field, { height: 96, textAlignVertical: 'top', paddingTop: 13 }]}
          />
        </View>
        <Text style={[styles.hint, { color: palette.textMuted }]}>{t('redesign.claimPrivacy')}</Text>
        {failed && <Text style={[styles.body, { color: palette.dangerText }]}>{t('common.somethingWentWrong')}</Text>}
        <SheetButton label={t('redesign.sendClaim')} enabled={ready} onPress={submit} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  label: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.semibold },
  hint: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  field: { borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, fontSize: 16, fontFamily: Fonts.regular },
});
