import type { MedicationCard } from '../../application/medication-card';
import type { Localizer } from '../../i18n';
import type { PdfPage } from '../../application/image-pdf';

/** Native builds have no canvas. They show and share the card as text. */
export async function drawCard(
  _card: MedicationCard,
  _i18n: Localizer,
): Promise<PdfPage[]> {
  return [];
}
