import { useCallback, useRef, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '@/components/redesign/sheet';

type Ask = { title: string; body: string; confirmLabel: string; tone?: 'danger' | 'primary' };

/**
 * confirmAsync's shape — await a yes or no — but drawn as the redesign's own
 * dialog instead of the phone's Alert, which looks nothing like the mockup on
 * Android. The screen renders `dialog` once, anywhere in its tree.
 *
 * Only for screens with no other Modal up at the moment of asking: on iOS a
 * second Modal opens behind the first (see memory: two modals on iOS), so
 * anything asked from inside the photo viewer still uses confirmAsync.
 */
export function useConfirm(): { confirm: (ask: Ask) => Promise<boolean>; dialog: ReactElement } {
  const { t } = useTranslation();
  const [ask, setAsk] = useState<Ask | null>(null);
  const resolver = useRef<((yes: boolean) => void) | null>(null);

  const confirm = useCallback((next: Ask) => {
    // A second ask while one is open answers the first with no.
    resolver.current?.(false);
    setAsk(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const answer = (yes: boolean) => {
    resolver.current?.(yes);
    resolver.current = null;
    setAsk(null);
  };

  const dialog = (
    <ConfirmDialog
      visible={ask !== null}
      title={ask?.title ?? ''}
      body={ask?.body ?? ''}
      confirmLabel={ask?.confirmLabel ?? ''}
      cancelLabel={t('common.cancel')}
      tone={ask?.tone ?? 'danger'}
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  );

  return { confirm, dialog };
}
