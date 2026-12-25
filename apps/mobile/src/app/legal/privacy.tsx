import { legalDocument } from '@locastar/shared';
import { useTranslation } from 'react-i18next';

import { LegalDocumentScreen } from '@/components/legal-page';

/**
 * The words live in packages/shared/src/legal.ts, which the website renders
 * too. Apple and Google hold locastar.se/legal/privacy on file, so the copy
 * there and the copy here have to be the same copy — not two that agree today.
 */
export default function PrivacyPolicyScreen() {
  const { i18n } = useTranslation();
  return <LegalDocumentScreen document={legalDocument('privacy', i18n.language)} />;
}
