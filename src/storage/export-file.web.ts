import { UserError, message } from '../i18n';

/** A download on an iPhone or iPad opens a page without a way back to the app. */
const onIos = () => 'standalone' in navigator;

export async function saveExport(
  filename: string,
  content: string | Uint8Array<ArrayBuffer>,
  mime: string,
  dialogTitle: string,
): Promise<void> {
  const file = new File([content], filename, { type: mime });
  if (onIos() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: dialogTitle });
      return;
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError')
        throw new UserError(message('common.shareCancelled'));
      // The share sheet could not open. A download is still possible.
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
