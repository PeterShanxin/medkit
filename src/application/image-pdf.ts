export interface PdfPage {
  jpeg: Uint8Array<ArrayBuffer>;
  pixelWidth: number;
  pixelHeight: number;
  /** Page size in PDF points. */
  width: number;
  height: number;
}

/** PDF reads this hexadecimal UTF-16 form in every language. */
function pdfText(value: string): string {
  const units = Array.from({ length: value.length }, (_, index) =>
    value.charCodeAt(index).toString(16).padStart(4, '0'),
  );
  return `<feff${units.join('')}>`;
}

/**
 * Wraps one JPEG per page in a PDF. Drawing the text as images keeps Chinese
 * and other medicine names readable without embedding a font for every script.
 */
export function imagePdf(
  pages: PdfPage[],
  title: string,
): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const write = (value: string | Uint8Array) => {
    const bytes = typeof value === 'string' ? encoder.encode(value) : value;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: () => void) => {
    offsets[id] = length;
    write(`${id} 0 obj\n`);
    body();
    write('\nendobj\n');
  };
  const pageId = (index: number) => 4 + index * 3;

  write('%PDF-1.4\n');
  object(1, () => write('<< /Type /Catalog /Pages 2 0 R >>'));
  object(2, () =>
    write(
      `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${pageId(index)} 0 R`).join(' ')}] >>`,
    ),
  );
  object(3, () => write(`<< /Title ${pdfText(title)} >>`));
  pages.forEach((page, index) => {
    const id = pageId(index);
    // i18n-exempt: PDF drawing commands
    const content = `q ${page.width} 0 0 ${page.height} 0 0 cm /Card Do Q`;
    object(id, () =>
      write(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Resources << /XObject << /Card ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`,
      ),
    );
    object(id + 1, () =>
      write(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`),
    );
    object(id + 2, () => {
      write(
        `<< /Type /XObject /Subtype /Image /Width ${page.pixelWidth} /Height ${page.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      );
      write(page.jpeg);
      write('\nendstream');
    });
  });
  const xref = length;
  write(
    `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets
      .slice(1)
      .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
      .join(
        '',
      )}trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );

  const file = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    file.set(chunk, position);
    position += chunk.length;
  }
  return file;
}
