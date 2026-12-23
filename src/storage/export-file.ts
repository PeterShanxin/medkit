import { userError } from '../i18n';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function saveExport(
  filename: string,
  content: string | Uint8Array<ArrayBuffer>,
  mime: string,
  dialogTitle: string,
): Promise<void> {
  if (!(await Sharing.isAvailableAsync()))
    throw userError('error.sharingUnavailable');
  const file = new File(Paths.cache, filename);
  try {
    file.create({ overwrite: true });
    file.write(content);
    await Sharing.shareAsync(file.uri, {
      mimeType: mime,
      dialogTitle,
    });
  } finally {
    if (file.exists) file.delete();
  }
}
