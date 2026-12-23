import type { MedicationCard } from '../../application/medication-card';
import type { PdfPage } from '../../application/image-pdf';

/** Native builds have no canvas. They show and share the card as text. */
export async function drawCard(_card: MedicationCard): Promise<PdfPage[]> {
  return [];
}
