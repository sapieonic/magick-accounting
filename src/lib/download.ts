/** Saves a blob (e.g. a generated PDF) through a temporary link. Browser-only. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking right after click() can cancel the download in some browsers;
  // release the blob once the download has had time to start.
  setTimeout(() => URL.revokeObjectURL(url), 40_000);
}
