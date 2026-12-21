// Code 128 (set B) barcodes as SVG, for printed slips and case papers. No package needed.
// Each pattern lists bar/space widths in modules: 6 widths = 11 modules per symbol; the stop is 7 widths = 13.
// The printout should be checked once with the desk's barcode scanner.

export const CODE128: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const START_B = 104;
const STOP = 106;

/** Symbol values for `text` in set B: start, characters, checksum, stop. Characters outside ASCII 32–127 become '?'. */
export function code128Values(text: string): number[] {
  const data = [...text].map((ch) => {
    const c = ch.charCodeAt(0);
    return c >= 32 && c <= 127 ? c - 32 : 31; // '?'
  });
  const check = (START_B + data.reduce((sum, v, i) => sum + v * (i + 1), 0)) % 103;
  return [START_B, ...data, check, STOP];
}

/** An SVG barcode for `text`, with a quiet zone and the text as its accessible label. */
export function code128Svg(text: string, opts: { height?: number; module?: number } = {}): string {
  const h = opts.height ?? 48;
  const m = opts.module ?? 2;
  const widths = code128Values(text).map((v) => CODE128[v]).join('');
  let x = 10 * m; // quiet zone
  const rects: string[] = [];
  [...widths].forEach((w, i) => {
    const width = Number(w) * m;
    if (i % 2 === 0) rects.push(`<rect x="${x}" y="0" width="${width}" height="${h}" />`);
    x += width;
  });
  const total = x + 10 * m;
  const label = text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label}" width="${total}" height="${h}" viewBox="0 0 ${total} ${h}" shape-rendering="crispEdges" fill="currentColor">${rects.join('')}</svg>`;
}
