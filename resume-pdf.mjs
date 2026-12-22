// Generate a selectable, single-column Letter PDF locally. The standard Helvetica
// fonts use WinAnsi. Use system printing for characters that need another font.
const extensions = new Map(
  Array.from('€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ', (s, i) => [s, 128 + i]),
)
function encodeRun(s) {
  let output = ''
  for (const c of s) {
    let code = c.codePointAt(0)
    if (code > 126 && (code < 160 || code > 255)) code = extensions.get(c)
    if (!code || code < 32)
      throw Error('Use Print for a PDF that preserves all characters in your résumé.')
    output += code.toString(16).padStart(2, '0')
  }
  return '<' + output + '>'
}
// All lengths and offsets below are ASCII byte counts. No user content is
// interpreted as PDF syntax. A nonportable glyph causes a visible fallback.
function serialize(pages) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' +
      pages.length +
      ' /Kids [' +
      pages.map((_, i) => 5 + 2 * i + ' 0 R').join(' ') +
      '] >>',
    ...['Helvetica', 'Helvetica-Bold'].map(
      (name) => '<< /Type /Font /Subtype /Type1 /BaseFont /' + name + ' /Encoding /WinAnsiEncoding >>',
    ),
  ]
  for (const rows of pages) {
    const stream = rows.join('\n') + '\n'
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' +
        (objects.length + 2) +
        ' 0 R >>',
    )
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream')
  }
  let file = '%PDF-1.4\n',
    offsets = '0000000000 65535 f \n'
  objects.forEach((obj, i) => {
    offsets += String(file.length).padStart(10, '0') + ' 00000 n \n'
    file += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
  })
  const xref = file.length
  file +=
    'xref\n0 ' +
    (objects.length + 1) +
    '\n' +
    offsets +
    'trailer\n<< /Size ' +
    (objects.length + 1) +
    ' /Root 1 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return new TextEncoder().encode(file)
}
function wrap(line, limit, measure) {
  let buffer = ''
  const parts = []
  for (let word of line.split(/\s+/)) {
    if (buffer && measure(buffer + ' ' + word) > limit) {
      parts.push(buffer)
      buffer = ''
    }
    // Long URLs and other unbroken tokens must never run off the page.
    if (measure(word) > limit) {
      for (const char of word) {
        if (buffer && measure(buffer + char) > limit) {
          parts.push(buffer)
          buffer = ''
        }
        buffer += char
      }
    } else buffer = buffer ? buffer + ' ' + word : word
  }
  if (buffer) parts.push(buffer)
  return parts
}
function fontMetrics() {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) throw Error('Text measurement is unavailable. Choose Print to save as PDF.')
  let previous
  return (s, size, bold) => {
    const font = (bold ? 'bold ' : '') + size + 'px Arial, Helvetica, sans-serif'
    if (font !== previous) {
      ctx.font = font
      previous = font
    }
    return ctx.measureText(s).width
  }
}
const headers =
  /^(?:(?:professional|technical|work|relevant|additional|academic|personal|selected|core) )?(?:experience|education|skills|projects|employment|work history|certifications|achievements|leadership|languages|awards|activities|interests|competencies|training|publications|qualifications|volunteering|coursework|summary|profile):?$/i
export function resumePDF(value, measure = fontMetrics()) {
  const source = value
    .normalize('NFC')
    .trim()
    .replace(/\r\n?/g, '\n')
    .replace(/[▪●‣]/g, '•')
    .replace(/[\u200b\ufeff]/g, '')
    .replaceAll('ﬁ', 'fi')
    .replaceAll('ﬂ', 'fl')
  if (!source) throw Error('Add text before downloading.')
  if (source.length > 30000) throw Error('Shorten the document before downloading.')
  const rows = source.split('\n').map((x) => x.trim())
  let page = [],
    y = 750,
    blank = false
  const pages = [page]
  const next = () => {
    page = []
    pages.push(page)
    y = 750
  }
  for (const [index, input] of rows.entries()) {
    if (!input) {
      blank = true
      continue
    }
    const name = index === 0
    const heading = !name && (headers.test(input) || /^[A-Z &/]{3,52}$/.test(input))
    const item = /^[-•–*]\s+/.test(input)
    const lead =
      !heading &&
      !item &&
      !name &&
      input.length < 145 &&
      (/^[-•–*]\s+/.test(rows[index + 1] || '') || /\b(?:19|20)\d\d\s*[-–—]/.test(input))
    const strong = name || heading || lead
    const size = name ? 20 : heading ? 11 : 10.5
    const space = name ? 25 : heading ? 15 : 14
    const width = item ? 489 : 501
    const text = item ? input.replace(/^[-•–*]\s+/, '') : input
    const lines = wrap(text, width, (s) => measure(s, size, strong))
    const before = blank ? 7 : heading ? 5 : 0
    blank = false
    const required = before + lines.length * space + (heading ? 42 : lead ? 17 : 0)
    if (page.length && y - required < 38 && required < 710) next()
    else if (page.length) y -= before
    for (const [n, line] of lines.entries()) {
      if (y - space < 38) next()
      y -= space
      const at = item ? 58 : 46
      const color = heading ? '0.03 0.34 0.28' : '0.08 0.15 0.20'
      const draw = (x, s) =>
        page.push(
          'BT /' +
            (strong ? 'F2' : 'F1') +
            ' ' +
            size +
            ' Tf ' +
            color +
            ' rg ' +
            x +
            ' ' +
            y +
            ' Td ' +
            encodeRun(s) +
            ' Tj ET',
        )
      if (item && !n) draw(46, '•')
      draw(at, line)
    }
    if (heading) {
      page.push('0.15 0.55 0.45 RG 0.55 w 46 ' + (y - 4) + ' m 566 ' + (y - 4) + ' l S')
      y -= 7
    } else y -= name ? 3 : 2
    if (pages.length > 50) throw Error('Use Print for this long document.')
  }
  return { bytes: serialize(pages), pages: pages.length }
}

// Some WebKit versions support stream readers but not asynchronous stream iteration.
// Consume each chunk through a reader and retain incomplete lines across chunks.
export async function pdfLines(page) {
  const reader = page.streamTextContent().getReader()
  const lines = []
  let text = ''
  let chars = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      for (const item of value.items) {
        if (typeof item.str !== 'string') continue
        chars += item.str.length
        if (chars > 80000) throw Error('This page has too much text. Paste a shorter résumé.')
        text += item.str
        if (item.hasEOL) {
          lines.push(text.trim())
          text = ''
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
  if (text.trim()) lines.push(text.trim())
  return lines
}
