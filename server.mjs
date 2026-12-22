import { normalize, orderJobs, sources, tailor, validUrl } from './matching.mjs'
// This deployment must also have its Google access setting set to Only myself.
function owner() {
  const current = Session.getActiveUser().getEmail().toLowerCase()
  const effective = Session.getEffectiveUser().getEmail().toLowerCase()
  if (!current || current !== effective || (__OWNER__ && current !== __OWNER__))
    throw Error('Sign in with the owner’s Google account.')
  return current
}
function guarded(work) {
  const lock = LockService.getScriptLock()
  lock.waitLock(12000)
  try {
    return work()
  } finally {
    lock.releaseLock()
  }
}
function load(store, key, initial) {
  const meta = store.getProperty(key)
  if (!meta) return initial
  const { n, prefix } = JSON.parse(meta)
  const props = store.getProperties()
  let data = ''
  for (let i = 0; i < n; i++) {
    if (!props[prefix + i]) throw Error('A stored section was unavailable. Try loading again.')
    data += props[prefix + i]
  }
  return JSON.parse(
    Utilities.ungzip(
      Utilities.newBlob(Utilities.base64Decode(data), 'application/x-gzip'),
    ).getDataAsString('UTF-8'),
  )
}
function save(store, key, value) {
  const packed = Utilities.base64Encode(
    Utilities.gzip(Utilities.newBlob(JSON.stringify(value), 'application/json')).getBytes(),
  )
  if (packed.length > 226000)
    throw Error('Workspace storage limit. Export and remove older items before saving.')
  const old = JSON.parse(store.getProperty(key) || 'null')
  // Remove leftovers from an interrupted staging write before retrying.
  for (const k of store.getKeys())
    if (k.startsWith(key + '.') && !k.startsWith(old?.prefix || 'never')) store.deleteProperty(k)
  const prefix = key + '.' + Utilities.getUuid() + '.'
  const chunks = packed.match(/.{1,7800}/g)
  const parts = {}
  chunks.forEach((s, i) => (parts[prefix + i] = s))
  store.setProperties(parts)
  // Keep the old pointer until every staged chunk can be read back intact.
  const staged = store.getProperties()
  if (chunks.some((part, i) => staged[prefix + i] !== part))
    throw Error('Incomplete storage write. The previous version is still available. Try again.')
  const pointer = JSON.stringify({ prefix, n: chunks.length })
  try {
    store.setProperty(key, pointer)
    if (store.getProperty(key) !== pointer)
      throw Error('Could not confirm the saved version. Reload before retrying.')
  } catch (error) {
    // A write can finish before the caller receives an acknowledgement.
    if (store.getProperty(key) !== pointer) throw error
  }
  // Once committed, cleanup must never turn a successful save into an error.
  // A later save already removes orphan chunks before staging its own data.
  if (old?.prefix) {
    try {
      for (const k of Object.keys(staged))
        if (k.startsWith(old.prefix) && !k.startsWith(prefix)) store.deleteProperty(k)
    } catch {
      console.warn('Deferred removal of old workspace chunks.')
    }
  }
}
const feedStore = () => PropertiesService.getScriptProperties()
const profileStore = () => PropertiesService.getUserProperties()
const profile = () =>
  load(profileStore(), 'profile', { v: 0, master: __BASE__, reviewed: false, records: {}, filters: {} })
const feed = () =>
  load(feedStore(), 'feed', {
    checked: 0,
    ok: 0,
    total: sources.length,
    jobs: [],
    failed: [],
    version: -1,
  })
function scheduled() {
  return ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'hourlyRolewatch_')
}
function ensureClock() {
  if (!scheduled()) ScriptApp.newTrigger('hourlyRolewatch_').timeBased().everyHours(1).create()
}
export function start() {
  owner()
  guarded(ensureClock)
  return refresh()
}
export function home() {
  owner()
  return HtmlService.createHtmlOutput(__HTML__)
    .setTitle('Rolewatch · Job inbox')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
}
export function workspace() {
  const email = owner()
  return guarded(() => {
    ensureClock()
    const p = profile(),
      f = feed()
    const needs = f.version !== p.v
    if (needs)
      f.jobs.forEach((j) => {
        j.draft = tailor(p.master, j)
      })
    f.lastFailure = Number(feedStore().getProperty('lastFailure')) || 0
    f.version = p.v
    return { email, p, f, active: scheduled() }
  })
}
export function update(next) {
  owner()
  return guarded(() => {
    const old = profile()
    if (old.v !== next.v)
      throw Error(
        'A newer version exists on another device. Copy your changes and reload before saving.',
      )
    if (typeof next.master !== 'string' || next.master.length > 24000)
      throw Error('Check the résumé and try again. The maximum is 24,000 characters.')
    if (Object.prototype.toString.call(next.records) !== '[object Object]')
      throw Error('Invalid application records. Your saved tracker has not changed.')
    for (const [id, r] of Object.entries(next.records)) {
      if (
        !/^[a-z0-9_-]+$/i.test(id) ||
        !r.job ||
        r.job.id !== id ||
        !validUrl(r.job.url) ||
        !['Saved', 'Applied', 'Hidden'].includes(r.status) ||
        String(r.draft || '').length > 30000
      )
        throw Error('Invalid job or résumé. Check the application link and text.')
    }
    next.v++
    save(profileStore(), 'profile', next)
    return next.v
  })
}
function fetchGroup(group) {
  try {
    const replies = UrlFetchApp.fetchAll(
      group.map((s) => ({
        url: s.url,
        muteHttpExceptions: true,
        followRedirects: true,
        headers: { Accept: 'application/json' },
      })),
    )
    return replies.map((res, i) => {
      try {
        if (res.getResponseCode() !== 200) return null
        const { jobs } = JSON.parse(res.getContentText())
        if (!Array.isArray(jobs)) return null
        const out = []
        for (const j of jobs) {
          try {
            const v = normalize(j, group[i])
            if (v) out.push(v)
          } catch {}
        }
        return out
      } catch (_) {
        return null
      }
    })
  } catch (_) {
    if (group.length === 1) return [null]
    const n = Math.ceil(group.length / 2)
    return [...fetchGroup(group.slice(0, n)), ...fetchGroup(group.slice(n))]
  }
}
export function scan(trigger = 'Hourly') {
  const store = feedStore()
  const mayRun = guarded(() => {
    if (+store.getProperty('lease') > Date.now() || +store.getProperty('last') > Date.now() - 120000)
      return false
    store.setProperty('lease', String(Date.now() + 370000))
    return true
  })
  if (!mayRun) return { busy: true }
  try {
    const available = [],
      failed = [],
      started = Date.now()
    for (let i = 0; i < sources.length; i += 6) {
      if (Date.now() - started > 190000) {
        failed.push(...sources.slice(i).map((s) => s.company))
        break
      }
      const group = sources.slice(i, i + 6)
      fetchGroup(group).forEach((rows, k) =>
        rows ? available.push(...rows) : failed.push(group[k].company),
      )
    }
    if (failed.length === sources.length)
      throw Error('All boards were unavailable. Last good results have been kept.')
    const result = guarded(() => {
      const previous = feed(),
        p = profile()
      const fallback = previous.jobs.filter(
        (j) =>
          failed.includes(j.company) &&
          (j.lastSeen || previous.checked) > Date.now() - 48 * 36e5 &&
          (!j.published || j.published >= Date.now() - 30 * 864e5),
      )
      const jobs = orderJobs([...available, ...fallback], 225)
      const previousById = new Map(previous.jobs.map((x) => [x.id, x]))
      for (const j of jobs) {
        j.firstSeen = previousById.get(j.id)?.firstSeen || previousById.get(j.id)?.lastSeen || Date.now()
        j.stale = failed.includes(j.company)
        if (!j.stale) j.lastSeen = Date.now()
        j.draft = tailor(p.master, j)
      }
      const checked = Date.now(),
        ok = sources.length - failed.length
      const data = {
        jobs,
        version: p.v,
        checked,
        failed,
        total: sources.length,
        ok,
        history: [
          {
            checked,
            ok,
            trigger,
            total: sources.length,
            count: jobs.length,
            elapsed: checked - started,
          },
          ...(previous.history || []),
        ].slice(0, 12),
      }
      for (;;) {
        try {
          data.history[0].count = data.jobs.length
          save(store, 'feed', data)
          break
        } catch (e) {
          if (!String(e.message).includes('storage limit') || data.jobs.length <= 15) throw e
          data.jobs.splice(Math.floor(data.jobs.length * 0.75))
        }
      }
      store.setProperty('last', String(data.checked))
      store.deleteProperty('lastFailure')
      return { boards: data.ok, jobs: data.jobs.length, failed }
    })
    console.log(JSON.stringify(result))
    return result
  } catch (error) {
    store.setProperty('lastFailure', String(Date.now()))
    throw error
  } finally {
    store.deleteProperty('lease')
  }
}
export function refresh() {
  owner()
  return scan('Manual')
}
