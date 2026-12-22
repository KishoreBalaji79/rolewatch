const deny =
  /automated|virtual recruiter|recruiting bot|automatically|AI recruiter|electronic assistant|messages? from|contact(?:ed)? (?:you\b|by\b)|we (?:may|will) (?:email|reach out)|emails? (?:from|will)|received? (?:an |any )?(?:email|message)|will come from|look out for|suspicious|accommodat|accessibility|disabilit|privacy|fraud|abuse|phishing|security concern|no[._-]?reply|(?:do not|don['’]t|never|refrain from) (?:directly )?(?:contact|reach(?:ing)? out|send|email|apply)|chat[ -]?bot|\b(?:ethics|compliance)@|complaints?|\bsend (?:you|candidates?)\b|will not (?:accept|respond)|equal opportunity|agenc(?:y|ies)|support@|reporting@|unsubscribe|ineligible|no unsolicited/i
const hiring =
  /hiring manager|recruit(?:er|ment|ing)|talent (?:acquisition|partner|team)|job (?:application|inquir)|apply (?:by|via)|to apply|(?:send|email).{0,42}(?:résumé|resume|cv)|(?:contact|reach out).{0,60}(?:role|position|job|application)/i
const human =
  /hiring manager|your recruiter|our recruiter|recruiter[:,]|talent (?:partner|acquisition)|connect with .{0,52}recruiter|reach out to [^@]+recruiter/i
const notName =
  /\b(?:manager|hiring|team|role|contact|talent|recruiter|recruiting|your|please|email|experience|interview|interviews|phone|screen|screening|assessment|panel|discussion|call|round|stage|process|video|review|meeting|conversation|introduction|reach|out|step|next)\b/i
const addresses = (text) =>
  new Set(
    (String(text || '').match(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi) || [])
      .map((address) => address.toLowerCase()),
  )

// A visible email and the target of its mailto link must agree.
function conflictingAddresses(blocks) {
  const blocked = new Set()
  for (const block of blocks) {
    if (!/mailto:/i.test(block)) continue
    const values = addresses(block)
    if (values.size > 1 || deny.test(block)) {
      for (const value of values) blocked.add(value)
    }
  }
  return blocked
}
export function isRecruitingInvite(text) {
  const clean = String(text || '').replace(/[^ @]+@[^ ]+/g, ' ')
  return (
    !deny.test(text) &&
    addresses(text).size <= 1 &&
    hiring.test(clean) &&
    /\b(?:contact|reach out|send|email (?:us|our|me|your)|apply by|apply via|to apply|questions|inquiries|application[s]? to)\b/i.test(
      clean,
    )
  )
}
export function verifiedContact(c = {}) {
  const out = { ...c }
  const listed = addresses(c.mailEvidence)
  if (
    !isRecruitingInvite(c.mailEvidence) ||
    (listed.size > 0 && !listed.has(String(c.email).toLowerCase()))
  ) {
    delete out.email
    delete out.mailEvidence
  }
  if (deny.test(c.profileEvidence) || !human.test(c.profileEvidence)) {
    delete out.linkedin
    delete out.profileEvidence
  }
  if (
    !c.person ||
    deny.test(c.nameEvidence) ||
    notName.test(c.person) ||
    !c.nameEvidence?.includes(c.person)
  ) {
    delete out.person
    delete out.role
    delete out.nameEvidence
  }
  return out
}
// Only extract explicit hiring evidence. Avoid employer-wide privacy and accessibility mailboxes.
export function contacts(raw, text) {
  const lines = text
    .replace(/\r/g, '')
    .split(/\n|(?<=[.!?])\s+(?=[A-Z])/)
    .map((x) => x.trim())
    .filter(Boolean)
  const ignore = deny
  const found = {}
  const decoded = String(raw || '').replace(
    /&(?:lt|gt|quot|amp);/g,
    (x) => ({ '&lt;': '<', '&gt;': '>', '&quot;': '"', '&amp;': '&' })[x],
  )
  const blocks = decoded.split(/<\/(?:p|li|div)>|<br\s*\/?>|\n/i)
  const blocked = conflictingAddresses(blocks)
  for (const line of lines) {
    if (line.includes('@') && ignore.test(line)) {
      for (const value of addresses(line)) blocked.add(value)
    }
  }
  const team = lines
    .map(
      (line) =>
        line.match(
          /\b(?:[Jj]oin(?:ing)?|[Oo]n|[Ww]ithin|[Pp]art of|[Aa]bout|[Oo]ur|[Ff]or|[Ww]ork with|[Ww]ith)\s+(?:the |our )?([A-Z][\w&/-]*(?: [A-Z][\w&/-]*){0,5} [Tt]eam)\b/,
        )?.[1],
    )
    .find((x) => x && !/recruiting|talent|interview|hiring|benefits|people team/i.test(x))
  if (team) found.team = team
  for (const line of lines) {
    if (ignore.test(line) || !hiring.test(line) || line.length > 520) continue
    const mail = line.match(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i)?.[0]
    const name = line.match(
      /(?:[Hh]iring [Mm]anager|[Rr]ecruiter|[Tt]alent [Pp]artner)\s*(?:is\s+|[,:–—-]\s*)?([A-Z][a-zà-ÿ'’-]+(?: [A-Z][a-zà-ÿ'’-]+){1,3})\b/,
    )
    const person = name?.[1]
    if (
      person &&
      person.split(' ').every((w) => /^[A-Z]/.test(w)) &&
      !notName.test(person) &&
      (!found.person || (!found.email && mail && isRecruitingInvite(line)))
    ) {
      found.person = person
      found.role = name[0]
        .split(person)[0]
        .replace(/[: ,–—-]+$| is $/g, '')
        .trim()
      found.nameEvidence = line.slice(0, 285)
    }
    if (mail && !blocked.has(mail.toLowerCase()) && !found.email && isRecruitingInvite(line)) {
      found.email = mail
      found.mailEvidence = line.slice(0, 285)
    }
    const profile = line.match(/https:\/\/(?:www\.)?linkedin\.com\/in\/[a-z0-9_%.-]+\/?/i)
    if (profile && !found.linkedin && human.test(line)) {
      found.linkedin = profile[0].replace(/\.$/, '')
      found.profileEvidence = line.slice(0, 285)
    }
  }
  for (const block of blocks) {
    if (block.length > 850 || ignore.test(block) || !hiring.test(block)) continue
    const email = block.match(/href=["']mailto:([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})(?=[?"'])/i)?.[1]
    const linkedin = block.match(
      /href=["'](https:\/\/(?:www\.)?linkedin\.com\/in\/[\w%.-]+\/?)[?"']/i,
    )?.[1]
    const evidence = block
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 285)
    if (email && !blocked.has(email.toLowerCase()) && !found.email && isRecruitingInvite(evidence)) {
      found.email = email
      found.mailEvidence = evidence
    }
    if (linkedin && !found.linkedin && human.test(evidence)) {
      found.linkedin = linkedin
      found.profileEvidence = evidence
    }
  }
  return verifiedContact(found)
}
// A listing length limit can split an emoji. Repair isolated surrogates only
// for the URL, leaving valid Unicode and the original draft unchanged.
function linkText(value) {
  return encodeURIComponent(value.replace(/[\uD800-\uDFFF]/gu, '\uFFFD'))
}
export function emailLink(address, subject, message) {
  const to = linkText(address).replace('%40', '@')
  return 'mailto:' + to + '?subject=' + linkText(subject.replace(/[\r\n]/g, ' ')) +
    '&body=' + linkText(message)
}
export function outreach(j, master, overlap) {
  const c = verifiedContact(j.contacts),
    name = master.split('\n')[0].trim().slice(0, 60)
  const focus = overlap.slice(0, 3).join(', ')
  // The manager and the recruiter accepting messages can be different people.
  const greet = (evidence) => {
    if (!c.person || !evidence?.includes(c.person)) return 'there'
    const roles = evidence.match(/\b(?:recruiter|hiring manager|talent partner)\b/gi)
    return roles?.length === 1 ? c.person.split(' ')[0] : 'there'
  }
  const to = greet(c.email ? c.mailEvidence : c.nameEvidence)
  const topic = c.team ? 'the ' + c.team : 'the team'
  const subject = 'Interest in ' + j.title + ' at ' + j.company
  const intro = focus ? 'My experience includes ' + focus + '. ' : ''
  const email =
    'Hi ' +
    to +
    ',\n\nI’m interested in the ' +
    j.title +
    ' role at ' +
    j.company +
    '. ' +
    intro +
    'I’d love to learn what ' +
    topic +
    ' is prioritizing for this hire. Are you the right person to ask, or could you point me to the recruiter for this opening?\n\n' +
    j.url +
    '\n\nThank you,\n' +
    name
  const greeting = 'Hi ' + greet(c.linkedin ? c.profileEvidence : c.nameEvidence) + ', '
  const role = 'I’m interested in the ' + j.title + ' role at ' + j.company + '. '
  const question = 'Who would be best to ask about ' + topic + '?'
  const note = [
    greeting + role + intro + question,
    greeting + role + question,
    greeting + 'Who is recruiting for ' + j.title + ' at ' + j.company + '?',
    greeting +
      'I’m interested in the engineering team at ' +
      j.company +
      '. Could you point me to the recruiter?',
    'Hi there, I’m interested in joining your engineering team. Could you point me to the recruiter for this opening?',
  ].find((value) => value.length <= 200)
  const keywords = j.company + ' ' + (c.person || 'technical recruiter')
  const teamSearch =
    'https://www.linkedin.com/search/results/people/?keywords=' +
    linkText(j.company + ' ' + (c.team || j.group) + ' engineering manager')
  const search =
    'https://www.linkedin.com/search/results/people/?keywords=' + linkText(keywords)
  return { subject, email, note, search, teamSearch }
}
