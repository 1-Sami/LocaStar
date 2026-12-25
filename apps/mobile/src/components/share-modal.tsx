import { searchShareCandidates, type ShareCandidate } from '@locastar/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Sheet, SheetButton } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { writeFailureMessage } from '@/lib/restriction';
import { supabase } from '@/lib/supabase';

export function ShareModal({
  visible,
  onClose,
  onShare,
  title,
  successNoun,
  successMessage,
  errorMessage,
  showNote = true,
}: {
  visible: boolean;
  onClose: () => void;
  onShare: (recipientId: string, note: string | null) => Promise<void>;
  title?: string;
  successNoun?: string;
  successMessage?: (name: string) => string;
  errorMessage?: string;
  showNote?: boolean;
}) {
  const { t } = useTranslation();
  const palette = usePalette();
  const { session } = useAuth();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ query: string; rows: ShareCandidate[] }>({
    query: '',
    rows: [],
  });
  const [selected, setSelected] = useState<ShareCandidate | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Nothing to ask for, so nothing to do — and deliberately no setState here.
    // Clearing the list from inside the effect is a synchronous state write on
    // every keystroke below the threshold; what should be shown is derived
    // below instead.
    if (!session || query.trim().length < 2 || selected) return;
    let cancelled = false;
    const trimmed = query.trim();
    const timeout = setTimeout(() => {
      searchShareCandidates(supabase, trimmed, session.user.id)
        .then((rows) => {
          if (!cancelled) setResults({ query: trimmed, rows });
        })
        .catch(() => {
          if (!cancelled) setResults({ query: trimmed, rows: [] });
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [query, session, selected]);

  /*
   * What to show, worked out rather than stored.
   *
   * Results remember the query they answer, so a slow reply for "sa" cannot
   * appear under a box that has since become "sam" — the same reason the admin
   * people search is written this way.
   */
  const visibleResults =
    !selected && query.trim().length >= 2 && results.query === query.trim() ? results.rows : [];

  const handleClose = () => {
    onClose();
    setQuery('');
    setResults({ query: '', rows: [] });
    setSelected(null);
    setNote('');
    setSubmitting(false);
    setSubmitted(false);
    setError(null);
  };

  const handleSubmit = async () => {
    if (!selected) return;
    setSubmitting(true);
    setError(null);
    try {
      await onShare(selected.id, note.trim() || null);
      setSubmitted(true);
    } catch {
      setError(await writeFailureMessage(session?.user.id, errorMessage ?? t('components.shareError'), t));
    } finally {
      setSubmitting(false);
    }
  };

  const name = (candidate: ShareCandidate) => candidate.username ?? candidate.displayName ?? t('components.unnamedUser');
  const field = [styles.input, { borderColor: palette.border, backgroundColor: palette.surfaceRaised, color: palette.text }];

  return (
    <Sheet visible={visible} onClose={handleClose} title={submitted ? t('components.shared') : (title ?? t('components.shareLocation'))} form>
      {submitted ? (
        <View style={styles.stack}>
          <Text style={[styles.body, { color: palette.textMuted }]}>
            {successMessage
              ? successMessage(selected ? name(selected) : t('components.theyFallback'))
              : t('components.sharedBody', {
                  name: selected ? name(selected) : t('components.theyFallback'),
                  where: successNoun ?? t('components.inTheirFavorites'),
                })}
          </Text>
          <SheetButton label={t('form.done')} onPress={handleClose} />
        </View>
      ) : (
        <View style={styles.stack}>
          {selected ? (
            <View style={[styles.person, styles.picked, { borderColor: palette.border, backgroundColor: palette.surfaceRaised }]}>
              <Avatar url={selected.avatarUrl} size={38} />
              <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                {name(selected)}
              </Text>
              <Pressable onPress={() => setSelected(null)} hitSlop={10} accessibilityRole="button">
                <Text style={[styles.change, { color: palette.accent }]}>{t('components.change')}</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={t('components.searchByUsername')}
                accessibilityLabel={t('components.searchByUsername')}
                placeholderTextColor={palette.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={field}
              />
              {visibleResults.map((candidate) => (
                <Pressable
                  key={candidate.id}
                  style={styles.person}
                  onPress={() => setSelected(candidate)}
                  accessibilityRole="button"
                  accessibilityLabel={name(candidate)}>
                  <Avatar url={candidate.avatarUrl} size={38} />
                  <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                    {name(candidate)}
                  </Text>
                </Pressable>
              ))}
              {/* Only once the answer for this exact text is in, so "nobody" never flashes while typing. */}
              {query.trim().length >= 2 && results.query === query.trim() && visibleResults.length === 0 && (
                <Text style={[styles.body, { color: palette.textMuted }]}>{t('components.noUsersFound')}</Text>
              )}
            </>
          )}

          {showNote && (
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={t('components.addNote')}
              accessibilityLabel={t('components.addNote')}
              placeholderTextColor={palette.textMuted}
              style={[field, styles.note]}
              multiline
            />
          )}

          {error && <Text style={[styles.body, { color: palette.dangerText }]}>{error}</Text>}

          <View style={{ marginTop: 5 }}>
            <SheetButton
              label={submitting ? t('components.sharing') : t('components.shareAction')}
              enabled={Boolean(selected) && !submitting}
              onPress={handleSubmit}
            />
          </View>
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 10 },
  body: { fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  input: {
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 13,
    fontSize: 16,
    fontFamily: Fonts.regular,
  },
  note: { height: 84, lineHeight: 23, textAlignVertical: 'top' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  picked: { paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderRadius: 13 },
  name: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  change: { fontSize: 15, fontFamily: Fonts.semibold },
});
