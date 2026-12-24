import { userError } from '../i18n';

/** Some phones report a saved export as plain text or as an unknown file. */
const accepted = '.json,application/json,text/plain,application/octet-stream';

/** Lets a person choose a file. Resolves with null when they choose none. */
export function pickTextFile(maxBytes: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accepted;
    input.style.display = 'none';
    input.oncancel = () => {
      input.remove();
      resolve(null);
    };
    input.onchange = () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) resolve(null);
      else if (file.size > maxBytes) reject(userError('error.backupTooLarge'));
      else
        file
          .text()
          .then(resolve, () => reject(userError('error.backupNotRead')));
    };
    document.body.appendChild(input);
    input.click();
  });
}
