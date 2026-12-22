import { zipSync, strToU8 } from 'fflate'
import { recipientFor } from './drafts.mjs'
import { verifiedContact } from './outreach.mjs'
const xml = (s) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
export function docx(input) {
  const body = input
    .trim()
    .split(/\r?\n/)
    .map((line, i) => {
      const text = line.trim()
      const header =
        i > 0 &&
        (/^[A-Z &]{3,50}$/.test(text) ||
          /^(?:education|experience|professional experience|skills|technical skills|summary|projects|awards|certifications|professional summary)$/i.test(
            text,
          ))
      const bullet = /^[-•▪–*]\s+/.test(text)
      const fmt = !i || header ? '<w:keepNext/>' : ''
      const tab = bullet ? '<w:ind w:left="240" w:hanging="240"/>' : ''
      const rule = header
        ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:color="33927D" w:space="3"/></w:pBdr>'
        : ''
      const type = !i ? 36 : header ? 22 : text ? 21 : 7
      const spacing = header ? 'before="64" w:after="105"' : !i ? 'after="75"' : 'after="38"'
      const color = header ? '125947' : '1E2B34'
      return (
        '<w:p><w:pPr>' +
        fmt +
        '<w:keepLines/>' +
        rule +
        '<w:spacing w:' +
        spacing +
        ' w:line="244" w:lineRule="auto"/>' +
        tab +
        '</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>' +
        (!i || header ? '<w:b/>' : '') +
        '<w:color w:val="' +
        color +
        '"/><w:sz w:val="' +
        type +
        '"/></w:rPr><w:t xml:space="preserve">' +
        xml(text) +
        '</w:t></w:r></w:p>'
      )
    })
    .join('')
  const doc =
    '<w:document xmlns:w="' +
    word +
    '"><w:body>' +
    body +
    '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="800" w:right="900" w:bottom="800" w:left="900" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr></w:body></w:document>'
  const encode = (text) => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + text)
  return zipSync(
    {
      '[Content_Types].xml': encode(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
      '_rels/.rels': encode(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ),
      'word/document.xml': encode(doc),
    },
    { level: 6 },
  )
}
export function csv(records, jobs = []) {
  const current = new Map(jobs.map((job) => [job.id, job]))
  const quote = (v) => {
    let plain = String(v || '').replace(/\r?\n/g, ' ')
    if (/^\s*[=+\-@\t\r]/.test(plain)) plain = "'" + plain
    return '"' + plain.replaceAll('"', '""') + '"'
  }
  const rows = Object.values(records).map((r) => {
    const listing = current.get(r.job.id) || r.job
    const contact = verifiedContact(listing.contacts)
    return [
      r.job.company,
      r.job.title,
      r.job.location,
      r.status,
      r.status === 'Applied' && r.applied ? new Date(r.applied).toISOString().slice(0, 10) : '',
      r.job.url,
      contact.person,
      contact.team,
      recipientFor(listing, contact, r),
      r.notes,
    ]
  })
  return (
    '\uFEFF' +
    [
      [
        'Company',
        'Role',
        'Location',
        'Status',
        'Applied date (UTC)',
        'Posting',
        'Contact',
        'Team',
        'Work email',
        'Notes',
      ],
      ...rows,
    ]
      .map((row) => row.map(quote).join(','))
      .join('\r\n')
  )
}
