export async function saveExport(
  filename: string,
  content: string | Uint8Array<ArrayBuffer>,
  mime: string,
  /** Only a device's share sheet has a title. */
  _dialogTitle: string,
): Promise<void> {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
