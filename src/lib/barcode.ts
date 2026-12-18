// Pure TypeScript Code-128B Barcode SVG generator (no native dependencies)
const CODE128_PATTERNS: string[] = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112"
];

export function encodeCode128Bars(input: string): number[] {
  const safe = (input || "0000").replace(/[^\x20-\x7E]/g, "?");
  const codes: number[] = [104]; // Start B
  let checksum = 104;
  for (let i = 0; i < safe.length; i++) {
    const val = safe.charCodeAt(i) - 32;
    const clamped = val >= 0 && val <= 94 ? val : 0;
    codes.push(clamped);
    checksum += clamped * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop

  const bars: number[] = [];
  for (const c of codes) {
    const pat = CODE128_PATTERNS[c] || CODE128_PATTERNS[0];
    for (const ch of pat) {
      bars.push(Number(ch));
    }
  }
  return bars;
}

export function buildBarcodeSvgString(code: string, height = 42): string {
  const widths = encodeCode128Bars(code);
  const totalUnits = widths.reduce((a, b) => a + b, 0);
  let x = 4;
  const rects: string[] = [];
  for (let i = 0; i < widths.length; i++) {
    const w = widths[i];
    if (i % 2 === 0) {
      rects.push(`<rect x="${x}" y="2" width="${w}" height="${height}" fill="#111827"/>`);
    }
    x += w;
  }
  const svgW = totalUnits + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${height + 16}" width="100%" height="${height + 16}">${rects.join("")}<text x="${svgW / 2}" y="${height + 13}" text-anchor="middle" font-family="monospace" font-size="10" fill="#111827">${escapeXml(code)}</text></svg>`;
}

function escapeXml(str: string): string {
  return str.replace(/[<>&'"]/g, (ch) =>
    ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch === "&" ? "&amp;" : ch === "'" ? "&apos;" : "&quot;"
  );
}
