// Staged text is scoped to one signed-in workspace in memory. No browser storage.
const fields = ['message', 'note', 'destination', 'subject']

function matches(a, b) {
  return (
    typeof a === 'string' && typeof b === 'string' && !!a.trim() &&
    a.trim().toLowerCase() === b.trim().toLowerCase()
  )
}

export function fromPosting(record) {
  const saved = record?.outreach
  return !!saved?.fromPosting || matches(saved?.destination, record?.job?.contacts?.email)
}

// If a listing changes, never redirect a saved message to the new contact.
// Manually supplied addresses remain separate from employer-provided addresses.
export function recipientFor(job, contact, record) {
  const saved = record?.outreach?.destination
  if (
    saved &&
    (fromPosting(record) || matches(saved, job.contacts?.email)) &&
    !matches(saved, contact.email)
  ) return ''
  return saved ?? contact.email ?? ''
}

export function baseline(job, contact, defaults, record) {
  const saved = record?.outreach
  return {
    message: saved?.message ?? defaults.email,
    note: saved?.note ?? defaults.note,
    destination: recipientFor(job, contact, record),
    subject: saved?.subject ?? defaults.subject,
  }
}

// Keep only fields the user actually edited. A refresh may supply a new contact,
// subject or message, which must not be silently replaced by a stale default.
export function stageDraft(drafts, job, base, field, value, isMail, tracked = false) {
  if (!fields.includes(field)) throw new Error('Unknown outreach field.')
  const previous = drafts.get(job.id)
  const { draft, ...snapshot } = job
  const changes = { ...previous?.changes }
  if (value === base[field]) delete changes[field]
  else changes[field] = { from: previous?.changes[field]?.from ?? base[field], value }
  const next = new Map(drafts)
  if (Object.keys(changes).length) {
    next.set(job.id, {
      job: previous?.job || snapshot,
      recipient: previous?.recipient ?? base.destination,
      tracked: previous?.tracked || tracked,
      changes,
      isMail,
    })
  } else next.delete(job.id)
  return next
}

export function readDraft(pending, base, tracked = false) {
  const values = { ...base }
  const conflicts = []
  for (const field of fields) {
    const change = pending?.changes[field]
    if (!change) continue
    if (change.from !== base[field] && change.value !== base[field]) conflicts.push(field)
    values[field] = change.value
  }
  // Never silently address edited text to a different recipient after a refresh.
  if (
    (pending?.changes.message || pending?.changes.subject) &&
    !pending.changes.destination &&
    pending.recipient !== base.destination
  ) conflicts.push('destination')
  if (pending?.tracked && !tracked) conflicts.push('removed')
  return { values, conflicts }
}

export function releaseDraft(drafts, id, expected) {
  if (drafts.get(id) !== expected) return drafts
  const next = new Map(drafts)
  next.delete(id)
  return next
}
