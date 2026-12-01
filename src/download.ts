/** Starts a browser download of generated text. The BOM helps Excel read accents in CSV. */
export function downloadText(content: string, fileName: string, mimeType = 'text/csv;charset=utf-8') {
  const parts = mimeType.startsWith('text/csv') ? ['﻿', content] : [content];
  const url = URL.createObjectURL(new Blob(parts, { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
