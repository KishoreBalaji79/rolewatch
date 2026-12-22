import assert from 'node:assert/strict'
import test from 'node:test'
import { contacts, verifiedContact, outreach, emailLink } from './outreach.mjs'
import { clean, normalize } from './matching.mjs'

const extract = (raw) => contacts(raw, clean(raw))
const draft = (data) => outreach({
  title: 'Frontend Engineer',
  company: 'Example',
  group: 'Frontend',
  contacts: data,
  url: 'https://example.org/jobs/7',
}, 'Example Applicant', ['React'])

test('an interview step is never used as a personal greeting, including existing snapshots', () => {
  for (const person of ['Phone Screen', 'Technical Interview', 'Interview Stage', 'Panel Discussion', 'Video Call']) {
    const nameEvidence = 'Hiring Manager: ' + person
    assert.equal(extract(nameEvidence).person, undefined, person)
    assert.equal(verifiedContact({person, role:'Hiring Manager', nameEvidence}).person, undefined)
  }
})

test('a second name cannot replace the recruiter who invited outreach', () => {
  const c = extract('Contact our recruiter Jane Doe at jane@example.org. Hiring manager: John Smith.')
  assert.equal(c.email, 'jane@example.org')
  assert.equal(c.person, 'Jane Doe')
  assert.match(draft(c).email, /^Hi Jane,/)
  assert.doesNotMatch(draft(c).email, /Hi John/)
})

test('use a neutral greeting for a separate mailbox, a separate profile or old mismatched data', () => {
  const nameEvidence = 'Hiring manager: John Smith.'
  const mailEvidence = 'For job inquiries, contact jobs@example.org.'
  const profileEvidence = 'Our recruiter: https://www.linkedin.com/in/example'
  const old = {person:'John Smith', role:'Hiring manager', nameEvidence, mailEvidence,
    email:'jobs@example.org', profileEvidence, linkedin:'https://www.linkedin.com/in/example'}
  assert.equal(verifiedContact(old).person, 'John Smith')
  assert.match(draft(old).email, /^Hi there,/)
  assert.match(draft(old).note, /^Hi there,/)
  const c = extract(nameEvidence + '\n' + mailEvidence)
  assert.equal(c.email, 'jobs@example.org')
  assert.match(draft(c).email, /^Hi there,/)
})

test('do not offer prohibited, automated, ethics, or sender-only addresses', () => {
  for (const line of [
    'For questions about the recruitment process, do not reach out to hiring@example.org.',
    'Please don’t contact our recruiter at hiring@example.org.',
    'Never email your resume to hiring@example.org.',
    'For job inquiries, please contact the chatbot at hiring@example.org.',
    'For recruitment questions contact ethics@example.org to report a complaint.',
    'Our recruitment staff will contact you from hiring@example.org.',
    'Our recruiter will send you an email from hiring@example.org.',
  ]) {
    assert.equal(extract('<p>'+line+'</p>').email, undefined, line)
    assert.equal(verifiedContact({email:'hiring@example.org',mailEvidence: line}).email, undefined, line)
  }
})

test('reject ambiguous addresses and visible labels that disagree with a mail link', () => {
  for (const raw of [
    'For recruiting questions, contact a@example.org or b@example.org.',
    '<p>Contact our recruiter at <a href="mailto:a@example.org">b@example.org</a>.</p>',
    '<p>Contact our recruiter at <a href="mailto:a@example.org,b@example.org">this email</a>.</p>',
    '<p>Contact our recruiter at <a href="mailto:a@example.org">email</a> or <a href="mailto:b@example.org">email</a>.</p>',
  ]) assert.equal(extract(raw).email, undefined, raw)
  assert.equal(verifiedContact({email:'old@example.org',mailEvidence:'Contact our recruiter at new@example.org.'}).email,undefined)
})

test('keep explicit invitations, visible source links and correct names', () => {
  assert.equal(extract('Contact your recruiter with questions at jobs@example.org.').email,'jobs@example.org')
  const raw = '<p>Contact our recruiter, Jane Doe: <a href="mailto:jobs@example.org?subject=Role">Email</a> <a href="https://www.linkedin.com/in/jane-example">Profile</a></p>'
  const src={company:'Example',type:'greenhouse',key:'example'}
  const c=normalize({id:7,title:'Frontend Engineer', location:{name:'Boston, MA'},
    absolute_url:'https://example.org/jobs/7',content:raw},src).contacts
  assert.equal(c.email,'jobs@example.org')
  assert.equal(c.linkedin,'https://www.linkedin.com/in/jane-example')
  assert.equal(c.person,'Jane Doe')
  assert.match(draft(c).email,/^Hi Jane,/)
  assert.match(draft(c).note,/^Hi Jane,/)
})

test('conflicting instructions suppress the address and multiple roles get neutral greetings', () => {
  const conflicting = 'For job inquiries, contact jobs@example.org.\nDo not contact jobs@example.org.'
  assert.equal(extract(conflicting).email, undefined)
  const mixed = extract('Hiring manager Jane Doe works with our recruiter John Smith at jobs@example.org for job inquiries.')
  assert.equal(mixed.email, 'jobs@example.org')
  assert.match(draft(mixed).email, /^Hi there,/)
})

test('split emoji in listing fields do not break LinkedIn or email drafts', () => {
  const title = ('X'.repeat(129) + '🌐').slice(0, 130)
  const role = { company: 'Company\udfff', group: 'Web', title, url: 'https://example.org/' }
  const result = outreach(role, 'Example', [])
  for (const link of [result.search, result.teamSearch]) {
    assert.match(new URL(link).searchParams.get('keywords'), /^Company� /)
  }
  const link = new URL(emailLink('jobs+team@example.org', result.subject, result.email + ' 🌐'))
  assert.match(link.searchParams.get('subject'), /X� at Company�/)
  assert.ok(link.searchParams.get('body').endsWith(' 🌐'))
  assert.equal(result.subject.includes(title), true)
})

test('recipient, subject and message remain separate in a draft link', () => {
  const href = emailLink('jobs%2Cteam@example.org', 'Hi\r\n&cc=extra', 'A & B\n#? 🌿')
  assert.ok(href.startsWith('mailto:jobs%252Cteam@example.org?'))
  assert.deepEqual([...new URL(href).searchParams], [
    ['subject', 'Hi  &cc=extra'],
    ['body', 'A & B\n#? 🌿'],
  ])
})
