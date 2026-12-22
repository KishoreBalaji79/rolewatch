import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseline, readDraft, releaseDraft, stageDraft } from './drafts.mjs'

const a = { id: 'a', company: 'Alpha', draft: 'Generated résumé' }
const b = { id: 'b', company: 'Beta' }
const defaults = { email: 'Hello', subject: 'Engineering', note: 'Connect?' }
const base = baseline(a, { email: 'team@example.org' }, defaults)

test('switching jobs restores each channel and edited fields independently', () => {
  const empty = new Map()
  let edits = stageDraft(empty, a, base, 'message', 'For Alpha', true)
  edits = stageDraft(edits, a, base, 'destination', 'alpha@example.org', true)
  edits = stageDraft(edits, a, base, 'subject', 'Question', true)
  edits = stageDraft(edits, a, base, 'note', 'Alpha team', false)
  edits = stageDraft(edits, b, base, 'message', 'For Beta', true)
  assert.equal(empty.size, 0)
  assert.equal(edits.size, 2)
  assert.equal(edits.get('a').isMail, false)
  assert.equal(edits.get('b').isMail, true)
  assert.deepEqual(readDraft(edits.get('a'), base).values, {
    message: 'For Alpha', destination: 'alpha@example.org', subject: 'Question', note: 'Alpha team',
  })
  assert.deepEqual(readDraft(edits.get('b'), base).values, { ...base, message: 'For Beta' })
})

test('a withdrawn posting remains identifiable without retaining its generated résumé', () => {
  const pending = stageDraft(new Map(), a, base, 'note', 'Edited', false).get('a')
  assert.deepEqual(pending.job, { id: 'a', company: 'Alpha' })
  assert.equal(a.draft, 'Generated résumé')
  assert.deepEqual(Object.keys(pending.changes), ['note'])
})

test('intentional blanks survive review and reverting the last change clears the draft', () => {
  let drafts = stageDraft(new Map(), a, base, 'destination', '', true)
  assert.equal(readDraft(drafts.get('a'), base).values.destination, '')
  drafts = stageDraft(drafts, a, base, 'destination', base.destination, true)
  assert.equal(drafts.size, 0)
  const saved = { outreach: { message: '', subject: '', note: '', destination: '' } }
  assert.deepEqual(baseline(a, { email: 'old@example.org' }, defaults, saved), saved.outreach)
})

test('a refresh merges untouched fields, flags conflicting changes and retains the local edit', () => {
  const edits = stageDraft(new Map(), a, base, 'message', 'Local', true)
  const latest = { ...base, note: 'New note', message: 'Remote' }
  const view = readDraft(edits.get('a'), latest)
  assert.deepEqual(view.conflicts, ['message'])
  assert.deepEqual(view.values, { ...latest, message: 'Local' })
  const revised = stageDraft(edits, a, latest, 'message', 'More typing', true)
  assert.deepEqual(readDraft(revised.get('a'), latest).conflicts, ['message'])
  assert.deepEqual(readDraft(edits.get('a'), view.values).conflicts, [])
  assert.equal(latest.message, 'Remote')
})

test('edited email cannot be silently redirected or saved over a removed record', () => {
  const drafts = stageDraft(new Map(), a, base, 'message', 'Edited', true, true)
  const target = { ...base, destination: 'other@example.org' }
  assert.deepEqual(readDraft(drafts.get('a'), target, true).conflicts, ['destination'])
  assert.deepEqual(readDraft(drafts.get('a'), base, false).conflicts, ['removed'])
  const manual = stageDraft(drafts, a, base, 'destination', 'mine@example.org', true, true)
  assert.deepEqual(readDraft(manual.get('a'), target, true).conflicts, ['destination'])
})

test('a dropped recruiting address is not restored by an old saved destination', () => {
  const job = { ...a, contacts: { email: 'support@example.org' } }
  const saved = { outreach: { destination: job.contacts.email, message: 'Saved text' } }
  const view = baseline(job, {}, defaults, saved)
  assert.equal(view.destination, '')
  assert.equal(view.message, 'Saved text')
  assert.equal(saved.outreach.destination, 'support@example.org')
})

test('a late save acknowledgement clears neither a newer edit nor another job', () => {
  let drafts = stageDraft(new Map(), a, base, 'message', 'First', true)
  const sent = drafts.get('a')
  drafts = stageDraft(drafts, a, base, 'message', 'Second', true)
  drafts = stageDraft(drafts, b, base, 'note', 'Beta', false)
  assert.equal(releaseDraft(drafts, 'a', sent), drafts)
  const after = releaseDraft(drafts, 'a', drafts.get('a'))
  assert.deepEqual([...after.keys()], ['b'])
  assert.equal(drafts.size, 2)
})

test('a saved listing recipient needs review after the posting withdraws or changes it', () => {
  const original = { email: 'first@example.org' }
  const record = { job: { ...a, contacts: original }, outreach: {
    message: 'For original team', destination: original.email,
  } }
  for (const contact of [{}, { email: 'second@example.org' }, original]) {
    const values = baseline({ ...a, contacts: contact }, contact, defaults, record)
    assert.equal(values.destination, contact === original ? original.email : '')
    assert.equal(values.message, 'For original team')
    assert.equal(record.outreach.destination, original.email)
  }
  const manual = { ...record, outreach: { destination: 'manual@example.org' } }
  assert.equal(baseline(a, {}, defaults, manual).destination, 'manual@example.org')
})

test('an unrelated job update retains the origin of the old email without overwriting it', () => {
  const contact = { email: 'new@example.org' }
  const current = { ...a, contacts: contact }
  const saved = { job: current, outreach: { destination: 'first@example.org', fromPosting: true } }
  assert.equal(baseline(current, contact, defaults, saved).destination, '')
  assert.equal(baseline(a, {}, defaults, saved).destination, '')
  assert.equal(saved.outreach.destination, 'first@example.org')
  const restored = { email: 'First@example.org' }
  assert.equal(baseline(a, restored, defaults, saved).destination, saved.outreach.destination)
})
