export interface PdfImagePage {
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

function encodeAscii(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Pure, dependency-free PDF 1.4 generator packing high-DPI A4 JPEG pages
 * via /DCTDecode streams with exact byte-offset xref table.
 */
export function buildPdfFromJpegs(pages: PdfImagePage[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot build PDF with zero pages');
  }

  const chunks: Uint8Array[] = [];
  let byteLen = 0;
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLen += b.length;
  };
  const pushAscii = (s: string) => pushBytes(encodeAscii(s));

  // Header + binary comment marker
  pushAscii('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object allocation:
  // 1: Catalog
  // 2: Pages
  // For page i (0..pages.length-1):
  //   pageObj = 3 + i * 3
  //   imgObj  = 4 + i * 3
  //   cntObj  = 5 + i * 3
  const totalObjects = 2 + pages.length * 3;
  const offsets = new Array<number>(totalObjects + 1).fill(0);

  const startObj = (id: number) => {
    offsets[id] = byteLen;
    pushAscii(`${id} 0 obj\n`);
  };
  const endObj = () => {
    pushAscii('\nendobj\n');
  };

  startObj(1);
  pushAscii('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  const kidsRefs = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  startObj(2);
  pushAscii(`<< /Type /Pages /Kids [ ${kidsRefs} ] /Count ${pages.length} >>`);
  endObj();

  pages.forEach((p, idx) => {
    const pageObjId = 3 + idx * 3;
    const imgObjId = 4 + idx * 3;
    const cntObjId = 5 + idx * 3;
    const imgName = `Im${idx}`;

    startObj(pageObjId);
    pushAscii(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_WIDTH_PT.toFixed(2)} ${A4_HEIGHT_PT.toFixed(2)}] ` +
        `/Resources << /ProcSet [/PDF /ImageC] /XObject << /${imgName} ${imgObjId} 0 R >> >> ` +
        `/Contents ${cntObjId} 0 R >>`
    );
    endObj();

    startObj(imgObjId);
    pushAscii(
      `<< /Type /XObject /Subtype /Image /Width ${Math.round(p.widthPx)} /Height ${Math.round(p.heightPx)} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(p.jpegBytes);
    pushAscii('\nendstream');
    endObj();

    const drawCmd = `q\n${A4_WIDTH_PT.toFixed(2)} 0 0 ${A4_HEIGHT_PT.toFixed(2)} 0 0 cm\n/${imgName} Do\nQ\n`;
    startObj(cntObjId);
    pushAscii(`<< /Length ${drawCmd.length} >>\nstream\n${drawCmd}endstream`);
    endObj();
  });

  const xrefOffset = byteLen;
  pushAscii(`xref\n0 ${totalObjects + 1}\n`);
  pushAscii('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id += 1) {
    pushAscii(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }

  pushAscii(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const result = new Uint8Array(byteLen);
  let pos = 0;
  for (const chunk of chunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  return result;
}
