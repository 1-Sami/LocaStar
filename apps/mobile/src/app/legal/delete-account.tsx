import { legalDocument } from '@locastar/shared';
import { useTranslation } from 'react-i18next';

import { LegalDocumentScreen } from '@/components/legal-page';

/**
 * Reachable without signing in, and required by Google Play — it has 404'd
 * once and blocked a review. The website serves the same document.
 */
export default function DeleteAccountInfoScreen() {
  const { i18n } = useTranslation();
  return <LegalDocumentScreen document={legalDocument('delete-account', i18n.language)} />;
}
