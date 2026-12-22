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
