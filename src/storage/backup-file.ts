import { File } from 'expo-file-system';
import { userError } from '../i18n';

/** Lets a person choose a file. Resolves with null when they choose none. */
export async function pickTextFile(maxBytes: number): Promise<string | null> {
  const { canceled, result } = await File.pickFileAsync({
    // Some file providers report a saved export as plain text or as an unknown file.
    mimeTypes: ['application/json', 'text/plain', 'application/octet-stream'],
  });
  if (canceled) return null;
  if (result.size > maxBytes) throw userError('error.backupTooLarge');
  try {
    return await result.text();
  } catch {
    throw userError('error.backupNotRead');
  }
}
