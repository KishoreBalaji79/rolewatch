import { contacts } from './outreach.mjs'
// Shared between scheduled discovery and the profile editor.
import { postingKey } from './sources.mjs'
export { sources } from './sources.mjs'
const tech =
  'React Native|React|TypeScript|JavaScript|Angular|Vue|Node.js|Spring Boot|Java|Python|Go|Rust|Kotlin|Swift|Ruby|Rails|C++|C#|.NET|PostgreSQL|MySQL|SQL|MongoDB|Redis|GraphQL|REST|Next.js|AWS|Azure|GCP|Docker|Kubernetes|Kafka|Jenkins|CI/CD|Git|HTML|CSS|Tailwind|Figma|Django|Flask|Express|Terraform|Scala|PHP|Elasticsearch|Spark|Snowflake|Linux|Svelte|iOS|Android'.split(
    '|',
  )
const esc = (s) => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')
const patterns = tech.map(
  (t) =>
    new RegExp(
      '(?:^|[^\\w])' +
        ({
          Go: '(?:Golang|Go(?=\\s*[,/]|\\s+programming))',
          'Node.js': 'node\\.?js',
          Vue: 'Vue(?:\\.js)?',
          PostgreSQL: 'Postgres(?:ql)?',
          'Next.js': 'next\\.?js',
        }[t] || esc(t)) +
        '(?=$|[^\\w])',
      'i',
    ),
)
export function skills(text) {
  return tech.filter((_, i) => patterns[i].test(text))
}
export function clean(s) {
  return String(s || '')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/<(?:br|\/(?:p|li|div|h\d))\b[^>]*>/gi, '\n')
    .replace(/<[^<>]*>/g, ' ')
    .replace(/&#(?:39|x27);|&rsquo;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n\s*/g, '\n')
    .trim()
}
export function validUrl(s) {
  return typeof s === 'string' && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>"\\]*)?$/i.test(s)
}
const us =
  /\b(Boston|Cambridge,? MA|San Francisco|Bay Area|New York|NYC|Brooklyn|Manhattan|Seattle|Bellevue|Austin|Chicago|Denver|Dallas|Houston|Atlanta|Raleigh|San Diego|San Jose|Los Angeles|Irvine|Miami|Palo Alto|Mountain View|Sunnyvale|Menlo Park|Cupertino|Redwood City|San Mateo|Oakland|Philadelphia|Washington,? D\.?C|Portland,? OR|Salt Lake City|Phoenix|Santa Clara|Boulder|Nashville|Jersey City|Somerville,? MA|San Bruno|Tampa|Minneapolis|Charlotte|Arlington,? VA|Massachusetts|California|Washington State|Texas|Colorado|Virginia|New Jersey|Pennsylvania|United States|USA|U\.S\.?A?|US)\b/i
const state =
  /,\s*(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/
export function isUS(s) {
  return String(s || '')
    .split(/\s*(?:;|\||·|\/)\s*/)
    .some((part) => {
      if (
        /\b(?:Canada|Toronto|Montr[eé]al|Ottawa|Calgary|United Kingdom|England|Australia|Mexico|Costa Rica|India|Ireland|Germany|Singapore|Ontario|British Columbia|UK)\b/i.test(
          part,
        ) &&
        !/\b(?:United States|USA|US|New Mexico|New England)\b/i.test(part)
      )
        return false
      return us.test(part) || state.test(part) || /^(?:NY|MA|WA|SF)(?:$|[ ,])/i.test(part)
    })
}
export function category(t) {
  if (
    /\b(?:intern(?:ship)?|manager|director|vice president|head of|principal|staff|distinguished|architect|fellow|lead|co[ -]?op|qa|test automation|sales engineer)\b/i.test(
      t,
    )
  )
    return ''
  if (/full[ -]?stack/i.test(t)) return 'Full-stack'
  if (/front[ -]?end|web (?:developer|engineer)|ui (?:developer|engineer)|react developer/i.test(t))
    return 'Frontend'
  if (/product engineer/i.test(t) && !/product engineering/i.test(t)) return 'Software'
  if (
    /software (?:development )?(?:developer|engineer)\b|back[ -]?end (?:developer|engineer)|java developer|web application developer|application developer|software development eng|\bswe\b/i.test(
      t,
    )
  )
    return 'Software'
  return ''
}
export function normalize(raw, src, now = Date.now()) {
  const a = src.type === 'ashby'
  const title = clean(raw.title).slice(0, 130),
    group = category(title)
  if (!group || raw.isListed === false) return null
  const places = a
    ? [raw, ...(Array.isArray(raw.secondaryLocations) ? raw.secondaryLocations : [])]
        .filter((x) => {
          const country = x?.address?.postalAddress?.addressCountry || x?.address?.addressCountry
          return country ? /^(US|USA|United States(?: of America)?)$/i.test(country) : isUS(x?.location)
        })
        .map((x) => x.location || 'United States')
    : [raw.location?.name].filter(isUS)
  const location = clean([...new Set(places.filter(Boolean))].join(' · ')).slice(0, 140)
  const url = a ? raw.jobUrl : raw.absolute_url
  if (!location || !validUrl(url)) return null
  const published = Date.parse(a ? raw.publishedAt : raw.first_published)
  if (published > now + 3e5 || published < now - 30 * 864e5) return null
  const text = clean(raw.descriptionPlain || raw.content || raw.descriptionHtml)
  const scope = location + ' ' + title
  // Prefer employer-supplied workplace type over generic remote and benefits text.
  const mode = /^(?:on[- ]?site|in[- ]?office)$/i.test(raw.workplaceType)
    ? 'On-site'
    : /^hybrid$/i.test(raw.workplaceType)
      ? 'Hybrid'
      : /^remote$/i.test(raw.workplaceType)
        ? 'Remote'
        : /\bhybrid\b/i.test(scope)
          ? 'Hybrid'
          : /\b(?:non[- ]?remote|not remote|on[- ]?site|in[- ]?office)\b/i.test(scope)
            ? 'On-site'
            : raw.isRemote || /\bremote\b/i.test(scope)
              ? 'Remote'
              : /\bhybrid (?:work|position|role|schedule|model|environment)|(?:work|role|position) (?:is )?(?:a )?hybrid\b/i.test(
                    text,
                  )
                ? 'Hybrid'
                : 'Unspecified'
  const money =
    raw.compensation?.compensationTierSummary ||
    text.match(/\$[\d,]{4,}(?:\.\d+)?\s*(?:-|–|—|to)\s*\$[\d,]{4,}/i)?.[0]
  const lines = text
    .split(/\n|(?<=[.?!])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 18 && s.length < 360)
  const evidence = lines
    .filter((s) =>
      /\d+\+?\s*(?:years?|yrs?)|proficien|you (?:will|have)|build |develop |experience (?:with|in)|working (?:with|on)/i.test(
        s,
      ),
    )
    .slice(0, 4)
  const visa =
    lines.find((s) =>
      /visa sponsorship|immigration sponsorship|work authorization|H-?1B|sponsor(?:ship|ing)?[^.]{0,45}visa|visa[^.]{0,45}sponsor|sponsorship (?:now|in the future)/i.test(
        s,
      ),
    ) || ''
  const id =
    src.key.replace(/[^a-z0-9-]/gi, '_') +
    '-' +
    String(raw.id || url.split('?')[0].split('/').filter(Boolean).pop())
      .replace(/[^a-z0-9_-]/gi, '_')
      .slice(0, 72)
  return {
    id,
    title,
    group,
    company: src.company,
    location,
    mode,
    url,
    published: published || 0,
    source: src.type,
    senior: /\bsenior\b|\bsr\b|level [45]|\bIV\b/i.test(title),
    skills: skills(text.replace(new RegExp(esc(src.company), 'gi'), ' ')).slice(0, 18),
    contacts: contacts(raw.content || raw.descriptionHtml, text),
    pay: clean(money).slice(0, 125),
    evidence,
    visa,
  }
}
export function orderJobs(items, limit = 160) {
  const map = new Map()
  for (const j of items.filter(Boolean)) {
    const key = postingKey(j.url)
    if (!map.has(key)) map.set(key, j)
  }
  const all = [...map.values()].sort((a, b) => b.published - a.published)
  const mid = all.filter((j) => !j.senior),
    senior = all.filter((j) => j.senior)
  const n = Math.min(senior.length, Math.max(Math.floor(limit * 0.17), limit - mid.length))
  return mid
    .slice(0, limit - n)
    .concat(senior.slice(0, n))
    .sort((a, b) => b.published - a.published)
}
export function matched(job, resume) {
  const profile = new Set(skills(resume))
  return job.skills.filter((t) => profile.has(t))
}
const bullet = /^\s*[-•▪–*]\s*/
const sectionTitle =
  /^(?:(?:professional|technical|work|relevant|other|additional|academic|personal|selected|core) )?(?:experience|education|skills|projects|employment|work history|certifications|achievements|leadership|languages|awards|activities|interests|competencies|training|publications|qualifications|volunteering|coursework)\b\s*:?/i
const summaryTitle = /^(?:(?:profile|professional|career) )?summary(?:\s*:.*)?$/i
function removeSummary(text) {
  const lines = text.split('\n')
  const at = lines.findIndex((line) => summaryTitle.test(line.trim()))
  if (at < 0) return text
  let end = at + 1
  while (end < lines.length) {
    const line = lines[end].trim()
    if (
      !line ||
      sectionTitle.test(line) ||
      /^[A-Z &/]{3,60}:?$/.test(line) ||
      bullet.test(line) ||
      /\b(?:19|20)\d\d\b\s*[-–—]/.test(line)
    )
      break
    end++
  }
  lines.splice(at, end - at)
  return lines.join('\n').replace(/\n{3,}/g, '\n\n')
}
function focusPattern(phrase) {
  return new RegExp('(?:^|[^a-z0-9_])' + esc(phrase) + '(?=$|[^a-z0-9_])', 'i')
}
function skillPhrase(values) {
  if (values.length <= 1) return values.join('')
  return values.slice(0, -1).join(', ') + ' and ' + values.at(-1)
}
export function tailor(resume, job, focus = '', short = false) {
  if (!resume.trim()) return ''
  const common = matched(job, resume)
  const priorities = focus
    .split(/,|\s+and\s+/i)
    .map((x) => x.trim())
    .filter(Boolean)
    .map(focusPattern)
  const rank = (s) =>
    priorities.filter((re) => re.test(s)).length * 100 +
    skills(s).filter((t) => common.includes(t)).length
  const rows = resume.trim().split(/\r?\n/)
  const out = []
  for (let i = 0; i < rows.length;) {
    let row = rows[i++].trimEnd()
    if (bullet.test(row)) {
      let block = [row]
      while (i < rows.length && bullet.test(rows[i])) block.push(rows[i++])
      out.push(...block.sort((a, b) => rank(b) - rank(a)).slice(0, short ? 2 : block.length))
    } else if (
      /^.{0,40}\b(?:skills|languages|frameworks|technologies|tools|databases|platforms|cloud|libraries|frontend|backend)\s*:/i.test(
        row,
      ) &&
      row.includes(',')
    ) {
      const [label, ...rest] = row.split(':')
      const vals = rest
        .join(':')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
      out.push(
        label +
          ': ' +
          vals
            .sort((a, b) => rank(b) - rank(a))
            .slice(0, short ? 8 : vals.length)
            .join(', '),
      )
    } else out.push(row)
  }
  if (common.length && !out.some((x) => /^Relevant skills:/i.test(x))) {
    const where = out.findIndex((x) => !x.trim())
    out.splice(
      where > 0 && where < 6 ? where : 1,
      0,
      'Relevant skills: ' +
        common
          .sort((a, b) => rank(b) - rank(a))
          .slice(0, short ? 4 : 7)
          .join(', '),
    )
  }
  return out.join('\n')
}
export function edit(text, job, request, master) {
  const s = request.trim(),
    lower = s.toLowerCase()
  const swap = s.match(
    /^(?:please )?(?:replace|change)\s+["“]?(.+?)["”]?\s+(?:with|to)\s+["“]?(.+?)["”]?$/i,
  )
  const focus = s.match(
    /\b(?:emphasize|prioritize|highlight|focus on|lead with|move)\s+(.+?)(?:\s+(?:to the top|first|more))?[.!]?$/i,
  )
  let result = text,
    reply = ''
  if (swap) {
    const term = swap[1]
    const prefix = /^\w/.test(term) ? '(^|[^\\w])' : '()'
    const suffix = /\w$/.test(term) ? '(?=$|[^\\w])' : ''
    result = text.replace(new RegExp(prefix + esc(term) + suffix, 'gi'), (_, left) => left + swap[2])
  } else if (
    /^(?:please )?(?:add|write|rewrite|draft|tailor|update|create|make)(?: me)? (?:a |an |the |my )?(?:(?:new|short|targeted|professional|brief|career|resume|résumé|custom|tailored) )*summary\b/i.test(
      s,
    )
  ) {
    const overlap = matched(job, master).filter((t) => skills(text).includes(t))
    if (!overlap.length)
      reply =
        'I couldn’t verify shared technologies in the draft and master résumé. Add a confirmed example first.'
    else {
      const clean = removeSummary(text)
      const rows = clean.split('\n')
      const existing = rows.findIndex((line) => /^Relevant skills:/i.test(line))
      if (existing >= 0) rows.splice(existing, 1)
      let at = rows.findIndex((row, i) => i > 0 && (sectionTitle.test(row.trim()) || !row.trim()))
      if (at < 0) at = Math.min(2, rows.length)
      rows.splice(
        at,
        0,
        '',
        'PROFESSIONAL SUMMARY',
        'Experienced with ' +
          skillPhrase(overlap.slice(0, 4)) +
          '. Interested in the ' +
          job.title +
          ' role at ' +
          job.company +
          '.',
        '',
      )
      result = rows
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
      reply =
        'I drafted a short summary from skills in your master résumé and the posting. Check that the wording fits your experience.'
    }
  } else if (
    /\b(?:strongest|best|most relevant|top)\s+(?:bullets?|examples?|points?|achievements?)\b/i.test(s)
  ) {
    const shared = matched(job, text)
    const rows = text
      .split('\n')
      .filter((row) => bullet.test(row))
      .map((row) => ({ row, hits: skills(row).filter((t) => shared.includes(t)).length }))
      .filter((x) => x.hits)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 3)
    reply = rows.length
      ? 'The strongest keyword matches in this draft are\n' + rows.map((x) => x.row).join('\n')
      : 'No bullet contains one of the posting’s recognized skills. Add a specific example you can verify.'
  } else if (/^(?:reset|start over|regenerate)/i.test(s)) result = tailor(master, job)
  else if (/shorter|shorten|concise|one page|trim|condense/.test(lower))
    result = tailor(text, job, '', true)
  else if (focus) {
    if (!focus[1].split(/,|\s+and\s+/i).some((x) => x.trim() && focusPattern(x.trim()).test(text)))
      reply = 'I couldn’t find that in this draft. Add a verified example in the editor first.'
    else result = tailor(text, job, focus[1])
  } else if (/^(?:please )?(remove|drop|delete) /i.test(s)) {
    let target = s.replace(/^(?:please )?(remove|drop|delete) (?:the |my )?/i, '').replace(/[.!]$/, '')
    if (/^(?:professional )?summary$/i.test(target)) result = removeSummary(text)
    else if (/^relevant skills$/i.test(target)) result = text.replace(/^Relevant skills:.*\n?/im, '')
    else
      result = text
        .split('\n')
        .filter((x) => !bullet.test(x) || !focusPattern(target).test(x))
        .join('\n')
  } else if (/^(?:add|append)(?: a)? bullet[: ]+/i.test(s)) {
    const item = s.replace(/^(?:add|append)(?: a)? bullet[: ]+/i, '').trim()
    if (item && text.split('\n').some((x) => bullet.test(x)))
      result = text.replace(/^[-•▪–*] .+$/m, (x) => x + '\n• ' + item)
    else reply = 'Select the right role in the editor and type the new bullet there.'
  } else if (/match|skills|missing|gap|compare|fit/.test(lower)) {
    const has = matched(job, text)
    reply =
      'In both: ' +
      (has.join(', ') || 'no matching keywords') +
      '. Posting only: ' +
      (job.skills.filter((t) => !has.includes(t)).join(', ') || 'none identified') +
      '. Include only skills you have used.'
  } else
    reply =
      'Try “Highlight React”, “Make it shorter”, “Replace X with Y”, “Remove summary”, “Draft a summary”, “Best bullets”, “Compare skills” or “Reset”. You can edit any line directly.'
  return {
    result,
    reply:
      reply ||
      (result === text
        ? 'No matching changes. Try an exact phrase.'
        : 'I prepared an edit. Review it before saving.'),
  }
}
