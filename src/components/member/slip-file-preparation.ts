export type SlipFileCompressor = (file: File) => Promise<File>;

export function isCurrentSlipFileSelection(selectionId: number, currentSelectionId: number): boolean {
  return selectionId === currentSelectionId;
}

/** Compress when possible and discard results that belong to an older file selection. */
export async function prepareSlipFileForUpload(
  file: File,
  compress: SlipFileCompressor,
  isCurrent: () => boolean
): Promise<File | null> {
  let preparedFile = file;
  try {
    preparedFile = await compress(file);
  } catch {
    // Compression is best-effort; the server still validates the final file size and MIME.
  }

  return isCurrent() ? preparedFile : null;
}
