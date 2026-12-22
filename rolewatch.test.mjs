import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalize,
  skills,
  matched,
  category,
  tailor,
  orderJobs,
  sources,
  edit,
  isUS,
  validUrl,
} from './matching.mjs'
import { readFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import vm from 'node:vm'

const now = Date.parse('2026-12-22T19:30Z')
const post = {
  id: 901,
  title: 'Software Engineer, Full Stack',
  location: { name: 'United States — Remote' },
  absolute_url: 'https://boards.greenhouse.io/example/jobs/901',
  content:
    '&lt;p&gt;Build and maintain React and Java services. 3+ years of experience with AWS and PostgreSQL.&lt;/p&gt;',
  first_published: '2026-12-22T08:00Z',
}
const job = normalize(post, sources[0], now)
const resume =
  'Example Name\n\nSkills: JavaScript, Java, React\n\nWORK\nEngineer\n• Developed JavaScript tooling\n• Built React components\n• Developed Java services\n\nPrior role\n• Ran reports'
test('Distinct ATS boards, valid role and publication fields', () => {
  assert.equal(new Set(sources.map((s) => s.url)).size, sources.length)
  assert.ok(sources.length >= 90)
  assert.equal(job.group, 'Full-stack')
  assert.equal(job.mode, 'Remote')
  assert.equal(job.published, Date.parse(post.first_published))
  assert.equal(job.evidence.length, 2)
  assert.equal(
    normalize({ ...post, first_published: null, updated_at: post.first_published }, sources[0], now)
      .published,
    0,
  )
  assert.equal(normalize({ ...post, first_published: '2025-12-12' }, sources[0], now), null)
})
test('filters and literal skill boundaries', () => {
  for (const t of [
    'Engineering Manager',
    'Staff Software Engineer',
    'Software Engineer Intern',
    'Lead Engineer',
    'Sales Engineer',
  ])
    assert.equal(category(t), '')
  assert.equal(category('Front End Developer'), 'Frontend')
  assert.equal(category('Software Development Engineer II'), 'Software')
  assert.equal(isUS('London, UK'), false)
  assert.equal(isUS('Toronto, Canada'), false)
  assert.equal(isUS('Cambridge, MA'), true)
  assert.deepEqual(skills('JavaScript'), ['JavaScript'])
  assert.deepEqual(skills('C++ C# Nodejs PostgreSQL'), ['Node.js', 'C++', 'C#', 'PostgreSQL'])
  assert.deepEqual(matched(job, resume), ['React', 'Java'])
})
test('Ashby with US secondary location and compensation', () => {
  const a = {
    title: 'Frontend Engineer',
    location: 'London',
    secondaryLocations: [{ location: 'Austin, TX' }],
    publishedAt: post.first_published,
    isRemote: false,
    jobUrl: 'https://jobs.ashbyhq.com/company/id',
    compensation: { compensationTierSummary: '$110,000–$145,000' },
    descriptionPlain: 'You will use React with TypeScript.',
  }
  const s = sources.find((x) => x.type === 'ashby')
  const result = normalize(a, s, now)
  assert.equal(result.location, 'Austin, TX')
  assert.equal(result.pay, a.compensation.compensationTierSummary)
  assert.equal(normalize({ ...a, isListed: false }, s, now), null)
  assert.equal(normalize({ ...a, secondaryLocations: [] }, s, now), null)
})
test('rejects malformed links and untrusted URLs', () => {
  for (const url of [
    'javascript:alert(1)',
    'http://example.com/a',
    'https://evil.org@x.com',
    'https://example.com/"bad',
    '//evil.com',
  ])
    assert.equal(validUrl(url), false)
  assert.equal(validUrl('https://careers.example.com/job?gh_jid=1010'), true)
})
test('deduplicates listings, preserves query-based job IDs', () => {
  assert.equal(orderJobs([job, job, null]).length, 1)
  assert.equal(orderJobs([job, { ...job, id: 'other', url: job.url + '?ref=abc' }]).length, 1)
  const base = 'https://example.com/jobs?gh_jid='
  assert.equal(
    orderJobs([
      { ...job, url: base + '123' },
      { ...job, url: base + '321' },
    ]).length,
    2,
  )
})
test('edits cannot move a bullet across employers and tailoring does not invent skills', () => {
  const draft = tailor(resume, job)
  assert.ok(!draft.includes('AWS'))
  assert.ok(!draft.includes('PostgreSQL'))
  assert.ok(draft.indexOf('React components') < draft.indexOf('JavaScript tooling'))
  assert.ok(draft.endsWith('Prior role\n• Ran reports'))
  assert.ok(edit(draft, job, 'Shorten it', resume).result.length < draft.length)
  assert.ok(edit(draft, job, 'Replace tooling with features', resume).result.includes('features'))
  assert.equal(edit(draft, job, 'Highlight Kafka', resume).result, draft)
  assert.equal(edit(draft, job, 'Reset', resume).result, draft)
  assert.match(edit(draft, job, 'Compare skills', resume).reply, /AWS/)
})
function harness() {
  const all = () => {
    const data = {}
    return {
      getProperties: () => ({ ...data }),
      setProperties: (p) => Object.assign(data, p),
      getProperty: (k) => data[k],
      setProperty: (k, v) => (data[k] = v),
      deleteProperty: (k) => delete data[k],
      getKeys: () => Object.keys(data),
    }
  }
  const db = all(),
    user = all()
  const owner = process.env.PRIVATE_PROFILE
    ? JSON.parse(readFileSync(process.env.PRIVATE_PROFILE)).owner
    : 'owner@example.test'
  const ctx = {
    Session: {
      getActiveUser: () => ({ getEmail: () => owner }),
      getEffectiveUser: () => ({ getEmail: () => owner }),
    },
    Utilities: {
      base64Encode: (b) => Buffer.from(b).toString('base64'),
      base64Decode: (t) => Buffer.from(t, 'base64'),
      getUuid: () => crypto.randomUUID(),
      newBlob: (s) => Buffer.from(s),
      gzip: (b) => ({ getBytes: () => gzipSync(b) }),
      ungzip: (b) => ({ getDataAsString: () => gunzipSync(b).toString() }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => db, getUserProperties: () => user },
    ScriptApp: { getProjectTriggers: () => [{ getHandlerFunction: () => 'hourlyRolewatch_' }] },
    UrlFetchApp: {
      fetchAll: (group) =>
        group.map(({ url }) => ({
          getResponseCode: () => (url.includes('stripe') ? 200 : 503),
          getContentText: () =>
            JSON.stringify({ jobs: [{ ...post, first_published: new Date().toISOString() }] }),
        })),
    },
  }
  vm.runInNewContext(readFileSync('out/Code.private.txt', 'utf8'), ctx)
  return ctx
}
test('every public endpoint rejects missing and different Google identities', () => {
  const ctx = harness()
  for (const email of ['', 'other@example.test']) {
    ctx.Session.getActiveUser = () => ({ getEmail: () => email })
    for (const fn of ['doGet', 'installRolewatch', 'getWorkspace', 'refreshJobs', 'saveWorkspace'])
      assert.throws(() => ctx[fn](), /owner/)
  }
})
test('scheduled fetch, partial source failure, résumé drafts, version conflicts, repeat protection', () => {
  const ctx = harness()
  assert.equal(ctx.installRolewatch().jobs, 1)
  const { p, f } = ctx.getWorkspace()
  assert.equal(f.failed.length, sources.length - 1)
  assert.equal(f.jobs.length, 1)
  const copy = { ...p, master: resume }
  assert.equal(ctx.saveWorkspace(copy), 1)
  assert.throws(() => ctx.saveWorkspace(p), /newer version/)
  assert.match(ctx.getWorkspace().f.jobs[0].draft, /React/)
  assert.equal(ctx.refreshJobs().busy, true)
})

import { contacts, outreach } from './outreach.mjs'
test('explicit recruiting evidence, no inferred contact, and no accessibility inboxes', () => {
  const raw =
    '<p>Contact our recruiter, Jane Doe: <a href="mailto:careers@example.test">Email</a> <a href="https://www.linkedin.com/in/janedoe">Profile</a></p>'
  const c = contacts(raw, 'Join the Core Platform team.\nContact our recruiter, Jane Doe: Email Profile')
  assert.equal(c.email, 'careers@example.test')
  assert.equal(c.person, 'Jane Doe')
  assert.equal(c.team, 'Core Platform team')
  assert.equal(c.linkedin, 'https://www.linkedin.com/in/janedoe')
  assert.deepEqual(
    contacts('', 'For recruiting accommodations, please email accessibility@example.org.'),
    {},
  )
  assert.deepEqual(contacts('', 'Call us about your account at help@example.org.'), {})
  const result = outreach({ ...job, contacts: c }, resume, ['React'])
  assert.match(result.email, /Hi Jane/)
  assert.match(result.note, /React/)
  assert.match(result.search, /linkedin.com/)
})

import { unzipSync, strFromU8 } from 'fflate'
import { docx, csv } from './documents.mjs'
import { fromAlert } from './sources.mjs'
test('Word export creates an editable, escaped résumé with no macros', () => {
  const files = unzipSync(docx('Alex D\nEXPERIENCE\n• A&B <Research> “2026”'))
  assert.deepEqual(Object.keys(files).sort(), [
    '[Content_Types].xml',
    '_rels/.rels',
    'word/document.xml',
  ])
  const xml = strFromU8(files['word/document.xml'])
  assert.ok(xml.includes('A&amp;B &lt;Research&gt; “2026”'))
  assert.match(xml, /w:pBdr/)
})
test('CSV exports defend against formula interpretation and preserve punctuation', () => {
  const out = csv({
    sample: { job: { ...job, company: '+7 company', title: 'Dev, "AI"' }, notes: '=cmd()' },
  })
  assert.ok(out.includes('"\'+7 company"'))
  assert.ok(out.includes('"Dev, ""AI"""'))
  assert.ok(out.includes('"\'=cmd()"'))
})
test('alert links open exact known jobs or offer an unsaved HTTPS URL', () => {
  assert.equal(fromAlert(job.url + '?utm_source=alert', [job]).id, job.id)
  assert.equal(fromAlert('javascript:alert(1)', [job]), null)
  assert.equal(fromAlert('https://jobs.example.org/77', [job]).id, undefined)
})
test('explicit foreign country overrides a similar US city name', () => {
  const a = {
    title: 'Frontend Engineer',
    location: 'San Jose',
    address: { addressCountry: 'Costa Rica' },
    publishedAt: post.first_published,
    jobUrl: 'https://jobs.ashbyhq.com/company/test',
  }
  assert.equal(
    normalize(
      a,
      sources.find((s) => s.type === 'ashby'),
      now,
    ),
    null,
  )
})
test('a saved job can use a company token containing a dot', () => {
  const a = {
    title: 'Frontend Engineer',
    location: 'Boston, MA',
    jobUrl: 'https://jobs.ashbyhq.com/company/id',
    publishedAt: post.first_published,
  }
  const normalized = normalize(a, { type: 'ashby', key: 'example.test', company: 'Sample' }, now)
  assert.match(normalized.id, /^[a-z0-9_-]+$/i)
})

import { isRecruitingInvite, verifiedContact } from './outreach.mjs'
test('virtual recruiter senders and recruiting-domain-only addresses are never suggested', () => {
  const sender = 'Some candidates may be contacted by our virtual recruiter andi@recruiting.example.org.'
  for (const s of [
    sender,
    'Emails will come from careers@example.com.',
    'Look out for your recruiter at hiring@example.org.',
    'Please send all recruitment process accommodation requests to hiring@example.org.',
    'Contact our recruiter about suspicious emails to fraud@example.org.',
    'We will contact you through our hiring team at careers@example.org.',
  ]) {
    assert.equal(contacts('<p>' + s + '</p>', s).email, undefined, s)
  }
  assert.equal(
    verifiedContact({ email: 'andi@recruiting.example.org', mailEvidence: sender }).email,
    undefined,
  )
  assert.equal(
    contacts('', 'To apply, send your resume to careers@example.org.').email,
    'careers@example.org',
  )
  assert.equal(
    contacts('', 'Contact the recruiter at talent@example.org if you have questions about the job.')
      .email,
    'talent@example.org',
  )
  assert.equal(isRecruitingInvite('Recruiting email will be sent to you.'), false)
})
test('a LinkedIn profile mentioned only in a team bio is not passed off as recruiter contact', () => {
  const c = contacts('', 'Work with our recruiting tools at https://linkedin.com/in/example.')
  assert.equal(c.linkedin, undefined)
})

import { postingKey } from './sources.mjs'
test('Greenhouse links from an alert open the same job as the branded site', () => {
  const branded = 'https://careers.example.com/roles?gh_jid=901&src=alert'
  assert.equal(postingKey(branded), postingKey(job.url))
  assert.equal(fromAlert(branded, [job]).url, job.url)
  assert.equal(
    postingKey('https://job-boards.greenhouse.io/sample/jobs/901?gh_src=abc#top'),
    postingKey(branded),
  )
  assert.notEqual(
    postingKey('https://example.org/jobs?jobId=42'),
    postingKey('https://example.org/jobs?jobId=43'),
  )
})
test('workplace type is authoritative and an international location does not appear as US remote', () => {
  const raw = {
    title: 'Software Engineer',
    location: 'Remote - Boston, MA',
    jobUrl: 'https://jobs.ashbyhq.com/sample/post',
    isRemote: true,
    descriptionPlain: 'Our team uses a hybrid cloud approach.',
  }
  const source = sources.find((s) => s.type === 'ashby')
  for (const [workplaceType, mode] of [
    ['Hybrid', 'Hybrid'],
    ['OnSite', 'On-site'],
    ['Remote', 'Remote'],
  ])
    assert.equal(normalize({ ...raw, workplaceType }, source, now).mode, mode)
  assert.equal(
    normalize({ ...raw, isRemote: false, location: 'Boston, MA' }, source, now).mode,
    'Unspecified',
  )
  for (const location of [
    'Toronto, CA',
    'San Jose, Costa Rica',
    'Boston, England',
    'London, United Kingdom',
    'Remote - Canada',
  ]) {
    assert.equal(isUS(location), false, location)
  }
  assert.equal(isUS('Paris, France · Houston, TX'), true)
})
test('tracker exports omit obsolete applied dates and blocked senders', () => {
  const exported = csv({
    a: {
      status: 'Saved',
      applied: Date.parse('2026-12-20'),
      job: {
        ...job,
        contacts: {
          email: 'careers@example.org',
          mailEvidence: 'Emails from our virtual recruiter come from careers@example.org.',
        },
      },
    },
  })
  assert.doesNotMatch(exported, /2026-12-20|careers@/)
})
test('short outreach notes stay within the 200-character drafting target', () => {
  for (const title of ['Frontend Engineer QA', 'Lead Developer '.repeat(8)]) {
    const note = outreach(
      { ...job, company: 'Rolewatch QA Fixture', title, contacts: { team: 'Test Platform team' } },
      resume,
      ['React', 'TypeScript', 'Node.js'],
    ).note
    assert.ok(note.length <= 200)
    assert.match(note, /\?$/)
    assert.match(note, /Rolewatch QA Fixture/)
  }
})
test('editing Java leaves JavaScript intact and removing a summary preserves adjacent sections', () => {
  const input =
    'Example Name\nPROFESSIONAL SUMMARY\nI create software in Java and JavaScript.\nEXPERIENCE\nEngineer\n• Developed JavaScript tools.\n• Built Java services.\nEDUCATION\nUniversity'
  assert.match(edit(input, job, 'Replace Java with Python', input).result, /Python and JavaScript/)
  assert.doesNotMatch(edit(input, job, 'Replace Java with Python', input).result, /PythonScript/)
  const body = edit(input, job, 'Remove summary', input).result
  assert.ok(body.endsWith(input.slice(input.indexOf('EXPERIENCE'))))
  assert.doesNotMatch(body, /I create/)
  assert.match(edit(input, job, 'Remove Java', input).result, /JavaScript tools/)
})
test('summary and bullet suggestions only reuse shared skills or original bullets', () => {
  const draft = tailor(resume, job)
  const a = edit(draft, job, 'Draft a summary', resume)
  assert.match(a.result, /PROFESSIONAL SUMMARY/)
  assert.doesNotMatch(a.result, /AWS|PostgreSQL/)
  assert.equal(a.result.split('PROFESSIONAL SUMMARY').length, 2)
  const b = edit(a.result, job, 'Rewrite my professional summary', resume)
  assert.equal(b.result.split('PROFESSIONAL SUMMARY').length, 2)
  assert.match(b.result, /Prior role/)
  const best = edit(draft, job, 'Best bullets', resume)
  assert.match(best.reply, /Built React components/)
  assert.equal(best.result, draft)
  assert.equal(edit('Alex', job, 'Draft a summary', 'Alex').result, 'Alex')
})
test('clock preserves first seen, records scheduled scans, surfaces outages and recovers', () => {
  const ctx = harness(),
    store = ctx.PropertiesService.getScriptProperties()
  ctx.installRolewatch()
  const first = ctx.getWorkspace().f
  assert.equal(first.history[0].trigger, 'Manual')
  store.deleteProperty('last')
  const original = ctx.UrlFetchApp.fetchAll
  ctx.UrlFetchApp.fetchAll = () => {
    throw new Error('network failure')
  }
  assert.throws(() => ctx.hourlyRolewatch_(), /unavailable/)
  const offline = ctx.getWorkspace().f
  assert.ok(offline.lastFailure >= offline.checked)
  assert.equal(offline.jobs.length, first.jobs.length)
  assert.equal(offline.checked, first.checked)
  assert.equal(store.getProperty('lease'), undefined)
  ctx.UrlFetchApp.fetchAll = original
  ctx.hourlyRolewatch_()
  const fresh = ctx.getWorkspace().f
  assert.equal(fresh.lastFailure, 0)
  assert.equal(fresh.history[0].trigger, 'Hourly')
  assert.equal(fresh.jobs[0].firstSeen, first.jobs[0].firstSeen)
})
test('interrupted profile updates keep the committed version and clear orphan chunks on retry', () => {
  const ctx = harness(),
    data = ctx.PropertiesService.getUserProperties()
  const initial = ctx.getWorkspace().p
  ctx.saveWorkspace({ ...initial, master: 'Original' })
  const saved = ctx.getWorkspace().p,
    commit = data.setProperty
  data.setProperty = (k, v) => {
    if (k === 'profile') throw Error('interrupted')
    return commit(k, v)
  }
  assert.throws(() => ctx.saveWorkspace({ ...saved, master: 'Incomplete' }), /interrupted/)
  assert.equal(ctx.getWorkspace().p.master, 'Original')
  data.setProperty = commit
  ctx.saveWorkspace({ ...saved, master: 'Final' })
  assert.equal(ctx.getWorkspace().p.master, 'Final')
  assert.equal(data.getKeys().length, 2)
})
test('manual applications persist separately from feed and updating master keeps saved drafts', () => {
  const ctx = harness()
  ctx.installRolewatch()
  const p = ctx.getWorkspace().p
  const id = 'manual-qa-1'
  const record = {
    job: { ...job, id, source: 'manual' },
    status: 'Saved',
    notes: 'Follow up',
    outreach: { note: 'Sample' },
    draft: 'Hand-edited',
  }
  ctx.saveWorkspace({ ...p, records: { [id]: record } })
  const second = ctx.getWorkspace().p
  ctx.saveWorkspace({ ...second, master: resume })
  const actual = ctx.getWorkspace().p.records[id]
  assert.equal(actual.draft, 'Hand-edited')
  assert.equal(actual.notes, 'Follow up')
  assert.equal(actual.outreach.note, 'Sample')
  assert.equal(actual.status, 'Saved')
})

import { resumePDF } from './resume-pdf.mjs'
const textWidth = (text, size, bold) => text.length * size * (bold ? 0.61 : 0.53)
test('PDF has selectable text with correct object offsets and escaped user content', () => {
  const { bytes, pages } = resumePDF(
    'Example D\nEXPERIENCE\n• Built React tooling (A & B) — 30% faster.',
    textWidth,
  )
  const source = new TextDecoder().decode(bytes)
  assert.match(source, /^%PDF-1\.4/)
  assert.ok(source.endsWith('%%EOF\n'))
  assert.equal(pages, 1)
  assert.ok(source.includes(Buffer.from('Built React tooling').toString('hex')))
  const xref = Number(source.match(/startxref\n(\d+)/)[1])
  const entries = source.slice(xref).split('trailer')[0].trimEnd().split('\n')
  assert.equal(entries[0], 'xref')
  entries
    .slice(3)
    .forEach((line, i) =>
      assert.ok(source.slice(Number(line.slice(0, 10))).startsWith(i + 1 + ' 0 obj\n')),
    )
  assert.throws(() => resumePDF('名', textWidth), /Print/)
})
test('PDF paginates long documents and wraps unbroken URLs without cutting off text', () => {
  const { bytes, pages } = resumePDF(
    'Alex Smith\n\nEXPERIENCE\n' +
      '• Built private applications for product teams.\n'.repeat(88) +
      'https://example.org/' +
      'a'.repeat(320) +
      '\nEnding line',
    textWidth,
  )
  const source = new TextDecoder().decode(bytes)
  assert.ok(pages > 1)
  assert.equal(source.match(/\/Type \/Page\b/g).length, pages)
  for (const [, baseline, hex] of source.matchAll(/(\d+) Td <([a-f0-9]+)> Tj/g)) {
    assert.ok(Number(baseline) >= 38 && Number(baseline) < 750)
    assert.ok(hex.length < 200)
  }
  assert.ok(source.includes(Buffer.from('Ending line').toString('hex')))
})

import { pdfLines } from './resume-pdf.mjs'
test('PDF import works in WebKit without an async iterator and joins split items across chunks', async () => {
  let released = false
  const results = [
    {
      value: {
        items: [
          { str: 'Alex ' },
          { str: 'Example', hasEOL: true },
          { str: '•' },
          { str: ' ' },
          { str: 'Re' },
        ],
      },
    },
    { value: { items: [{ str: 'act' }, { str: ' projects', hasEOL: true }, { str: 'End' }] } },
    { done: true },
  ]
  const reader = {
    read: async () => results.shift(),
    releaseLock: () => {
      released = true
    },
  }
  const page = { streamTextContent: () => ({ getReader: () => reader }) }
  assert.deepEqual(await pdfLines(page), ['Alex Example', '• React projects', 'End'])
  assert.ok(released)
  released = false
  reader.read = async () => {
    throw Error('bad content')
  }
  await assert.rejects(pdfLines(page), /bad content/)
  assert.ok(released)
})

test('simulated four-day run with 101 employer boards, source failures, recovery and stale expiry', () => {
  const ctx = harness(),
    db = ctx.PropertiesService.getScriptProperties()
  let clock = Date.parse('2026-12-22T20:10:00Z')
  const step = 3600000
  ctx.Date = class extends Date {
    static now() {
      return clock
    }
  }
  const baseline = clock
  const failCompany = sources[0].company
  let requests = 0,
    staleSeen = 0,
    recovered = 0,
    outages = 0,
    largest = 0
  const sourceByUrl = new Map(sources.map((x, i) => [x.url, i]))
  ctx.UrlFetchApp.fetchAll = (batch) =>
    batch.map(({ url }) => {
      requests++
      const k = sourceByUrl.get(url),
        i = (clock - baseline) / step
      assert.ok(k >= 0)
      const fail = i === 9 || i === 55 || (k === 0 && i > 0 && i <= 50) || (k === 5 && i % 8 === 1)
      const timestamp = new ctx.Date(baseline).toISOString()
      const jobs = [0, 1].map((j) => {
        const id = 10000 + k * 10 + j
        return {
          id,
          isListed: true,
          jobUrl: 'https://jobs.ashbyhq.com/board/' + id,
          absolute_url: 'https://job-boards.greenhouse.io/example/jobs/' + id,
          location: sources[k].type === 'ashby' ? 'Remote - USA' : { name: 'New York, NY' },
          title: 'Full-Stack Software Engineer ' + id,
          first_published: timestamp,
          publishedAt: timestamp,
          descriptionPlain:
            '3+ years of experience with React and Java. Develop and maintain applications with TypeScript, React and AWS.',
        }
      })
      return {
        getResponseCode: () => (fail ? 503 : 200),
        getContentText: () => JSON.stringify({ jobs }),
      }
    })
  const initial = ctx.getWorkspace().p
  ctx.saveWorkspace({ ...initial, master: resume })
  for (let hour = 0; hour < 96; hour++) {
    clock = baseline + hour * step
    if (hour === 9 || hour === 55) {
      const saved = ctx.getWorkspace().f
      assert.throws(() => ctx.hourlyRolewatch_(), /unavailable/)
      const { f } = ctx.getWorkspace()
      assert.equal(f.checked, saved.checked)
      assert.equal(f.jobs.length, saved.jobs.length)
      assert.equal(f.lastFailure, clock)
      assert.equal(db.getProperty('lease'), undefined)
      outages++
      continue
    }
    const result = ctx.hourlyRolewatch_()
    const { f } = ctx.getWorkspace()
    assert.equal(f.checked, clock)
    assert.ok(f.history.length <= 12)
    assert.ok(f.jobs.length >= 198)
    assert.ok(f.jobs.every((j) => j.draft.includes('React')))
    assert.equal(f.lastFailure, 0)
    assert.equal(f.total, sources.length)
    assert.ok(!result.busy)
    assert.equal(ctx.refreshJobs().busy, true)
    const set = f.jobs.filter((x) => x.company === failCompany)
    if (hour > 0 && hour < 48) {
      assert.equal(set.length, 2)
      assert.ok(set.every((x) => x.stale && x.firstSeen === baseline))
      staleSeen++
    }
    if (hour >= 48 && hour <= 50) assert.equal(set.length, 0)
    if (hour > 50) {
      assert.equal(set.length, 2)
      assert.ok(set.every((x) => !x.stale))
      recovered++
    }
    const props = db.getProperties()
    assert.ok(Object.values(props).every((v) => Buffer.byteLength(v) <= 9000))
    largest = Math.max(largest, Buffer.byteLength(JSON.stringify(props)))
  }
  assert.equal(outages, 2)
  assert.equal(staleSeen, 46)
  assert.equal(recovered, 44)
  assert.ok(largest < 500000)
  assert.equal(requests, 96 * sources.length)
})

test('an empty but valid board withdraws old vacancies while keeping personal notes', () => {
  const ctx = harness()
  ctx.hourlyRolewatch_()
  const { p, f } = ctx.getWorkspace()
  const entry = f.jobs[0]
  ctx.saveWorkspace({
    ...p,
    records: {
      [entry.id]: { job: entry, status: 'Applied', notes: 'Recruiter call', applied: Date.now() },
    },
  })
  const store = ctx.PropertiesService.getScriptProperties()
  store.deleteProperty('last')
  ctx.UrlFetchApp.fetchAll = (batch) =>
    batch.map(() => ({ getResponseCode: () => 200, getContentText: () => '{"jobs":[]}' }))
  ctx.hourlyRolewatch_()
  const newer = ctx.getWorkspace()
  assert.equal(newer.f.jobs.length, 0)
  assert.equal(newer.p.records[entry.id].notes, 'Recruiter call')
  assert.equal(newer.p.records[entry.id].status, 'Applied')
})
test('a second installation reuses the same hourly trigger', () => {
  const ctx = harness(),
    triggers = []
  ctx.ScriptApp.getProjectTriggers = () => triggers
  ctx.ScriptApp.newTrigger = (name) => ({
    timeBased() {
      return this
    },
    everyHours(n) {
      assert.equal(n, 1)
      return this
    },
    create() {
      triggers.push({ getHandlerFunction: () => name })
    },
  })
  ctx.installRolewatch()
  ctx.installRolewatch()
  assert.equal(ctx.getWorkspace().active, true)
  assert.equal(triggers.length, 1)
})
test('invalid or overlong profile updates and non-HTTPS records cannot replace valid data', () => {
  const ctx = harness()
  const p = ctx.getWorkspace().p
  assert.throws(() => ctx.saveWorkspace({ ...p, master: null }), /résumé/)
  assert.throws(() => ctx.saveWorkspace({ ...p, master: 'a'.repeat(24001) }), /24,000/)
  assert.throws(
    () =>
      ctx.saveWorkspace({
        ...p,
        records: { example: { status: 'Saved', job: { id: 'example', url: 'http://example.org/job' } } },
      }),
    /Invalid job/,
  )
  const after = ctx.getWorkspace().p
  assert.equal(after.v, p.v)
  assert.equal(after.master, p.master)
})

test('a committed application stays saved when old chunk cleanup or acknowledgement fails', () => {
  for (const failure of ['cleanup', 'acknowledgement']) {
    const ctx = harness()
    const db = ctx.PropertiesService.getUserProperties()
    ctx.saveWorkspace({ ...ctx.getWorkspace().p, master: resume })
    const old = ctx.getWorkspace().p
    const previous = JSON.parse(db.getProperty('profile')).prefix
    const originalDelete = db.deleteProperty
    const originalSet = db.setProperty
    db.deleteProperty = (k) => {
      if (failure === 'cleanup' && k.startsWith(previous)) throw Error('cleanup unavailable')
      return originalDelete(k)
    }
    db.setProperty = (k, v) => {
      originalSet(k, v)
      if (failure === 'acknowledgement' && k === 'profile') throw Error('acknowledgement lost')
    }
    const record = {
      job, status: 'Applied', applied: now, notes: 'Fixture', draft: 'Edited copy',
      outreach: { note: 'Example note' },
    }
    const next = { ...old, records: { [job.id]: record } }
    assert.equal(ctx.saveWorkspace(next), old.v + 1)
    db.deleteProperty = originalDelete
    db.setProperty = originalSet
    const current = ctx.getWorkspace().p
    assert.deepEqual(JSON.parse(JSON.stringify(current.records[job.id])), record)
    assert.equal(current.master, resume)
    assert.throws(() => ctx.saveWorkspace(old), /newer version/)
    ctx.saveWorkspace({ ...current, reviewed: true })
    assert.equal(db.getKeys().some((k) => k.startsWith(previous)), false)
    assert.equal(ctx.getWorkspace().p.records[job.id].draft, 'Edited copy')
  }
})

test('partial multi-chunk writes never replace a readable workspace', () => {
  const ctx = harness()
  const db = ctx.PropertiesService.getUserProperties()
  ctx.saveWorkspace({ ...ctx.getWorkspace().p, master: resume })
  const saved = ctx.getWorkspace().p
  const manifest = db.getProperty('profile')
  const original = db.setProperties
  let chunks
  db.setProperties = (parts) => {
    const rows = Object.entries(parts)
    chunks = rows.length
    original(Object.fromEntries(rows.slice(0, -1)))
  }
  const large = Array.from({ length: 590 }, () => crypto.randomUUID()).join('\n')
  assert.throws(() => ctx.saveWorkspace({ ...saved, master: large }), /incomplete/i)
  assert.ok(chunks > 1)
  assert.equal(db.getProperty('profile'), manifest)
  assert.deepEqual(ctx.getWorkspace().p, saved)
  db.setProperties = original
  ctx.saveWorkspace({ ...saved, master: large })
  assert.equal(ctx.getWorkspace().p.master, large)
  assert.equal(db.getKeys().length, chunks + 1)
})

test('repeated board contact changes never silently redirect saved outreach or alter applications', () => {
  const ctx = harness()
  const db = ctx.PropertiesService.getScriptProperties()
  function scanWith(content) {
    db.deleteProperty('last')
    ctx.UrlFetchApp.fetchAll = (batch) =>
      batch.map(({ url }) => ({
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify({
          jobs: url === sources[0].url
            ? [{ ...post, content, first_published: new Date().toISOString() }] : [],
        }),
      }))
    ctx.hourlyRolewatch_()
    return ctx.getWorkspace()
  }
  const first = scanWith('For job inquiries, contact first@example.org.')
  const listing = first.f.jobs[0]
  assert.equal(listing.contacts.email, 'first@example.org')
  const record = {
    job: listing, status: 'Applied', applied: now, draft: 'Original edit', notes: 'Fixture',
    outreach: { destination: listing.contacts.email, message: 'Hello first team' },
  }
  ctx.saveWorkspace({ ...first.p, records: { [listing.id]: record } })
  const saved = ctx.getWorkspace().p
  for (const [line, expected] of [
    ['Do not contact first@example.org for job inquiries.', undefined],
    ['For job inquiries, contact second@example.org.', 'second@example.org'],
    ['For job inquiries, contact first@example.org.', 'first@example.org'],
  ]) {
    const { f, p } = scanWith(line)
    assert.equal(f.jobs[0].contacts.email, expected)
    assert.equal(f.jobs[0].firstSeen, listing.firstSeen)
    assert.deepEqual(p, saved)
    const exported = csv(p.records, f.jobs)
    if (expected === listing.contacts.email) assert.match(exported, /first@example.org/)
    else assert.doesNotMatch(exported, /first@example.org|second@example.org/)
  }
})

test('an interrupted feed write retains the last scan, releases the lease and recovers', () => {
  const ctx = harness()
  const db = ctx.PropertiesService.getScriptProperties()
  ctx.hourlyRolewatch_()
  const initial = ctx.getWorkspace()
  const original = db.setProperties
  db.deleteProperty('last')
  db.setProperties = () => {}
  assert.throws(() => ctx.hourlyRolewatch_(), /incomplete/i)
  assert.equal(db.getProperty('lease'), undefined)
  const offline = ctx.getWorkspace()
  assert.deepEqual(offline.f.jobs, initial.f.jobs)
  assert.deepEqual(offline.f.history, initial.f.history)
  assert.deepEqual(offline.p, initial.p)
  db.setProperties = original
  ctx.hourlyRolewatch_()
  const latest = ctx.getWorkspace()
  assert.equal(latest.f.history.length, 2)
  assert.equal(latest.f.lastFailure, 0)
  assert.equal(latest.f.jobs[0].firstSeen, initial.f.jobs[0].firstSeen)
})

test('malformed record lists cannot wipe the tracker', () => {
  const ctx = harness()
  const record = { job, status: 'Saved', notes: 'Keep this note' }
  ctx.saveWorkspace({ ...ctx.getWorkspace().p, records: { [job.id]: record } })
  const saved = ctx.getWorkspace().p
  assert.throws(() => ctx.saveWorkspace({ ...saved, records: [] }), /records/i)
  assert.deepEqual(ctx.getWorkspace().p, saved)
})
