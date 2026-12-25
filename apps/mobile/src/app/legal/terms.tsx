import { legalDocument } from '@locastar/shared';
import { useTranslation } from 'react-i18next';

import { LegalDocumentScreen } from '@/components/legal-page';

/** See the note in privacy.tsx — the text is shared with the website. */
export default function TermsScreen() {
  const { i18n } = useTranslation();
  return <LegalDocumentScreen document={legalDocument('terms', i18n.language)} />;
}
