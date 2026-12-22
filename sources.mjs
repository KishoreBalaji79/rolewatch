// Public company board slugs. The optional suffix is the employer's display name.
const boards = {
  greenhouse: [
    'Stripe',
    'Figma',
    'Cloudflare',
    'Datadog',
    'MongoDB',
    'HubSpotJobs:HubSpot',
    'Robinhood',
    'Coinbase',
    'Reddit',
    'Pinterest',
    'Dropbox',
    'Twilio',
    'Discord',
    'Affirm',
    'Airtable',
    'Gusto',
    'Brex',
    'Instacart',
    'Duolingo',
    'Chime',
    'Lyft',
    'Coursera',
    'Samsara',
    'Toast',
    'Klaviyo',
    'Webflow',
    'ScaleAI:Scale AI',
    'Vercel',
    'Asana',
    'doorDashUSA:DoorDash',
    'Anthropic',
    'Mixpanel',
    'Twitch',
    'Ketryx',
    'Starburst',
    'Pixability',
    'Fairmarkit',
    'InterSystems',
    'applytosuno:Suno',
    'Kalshi',
    'sigmacomputing:Sigma Computing',
    'savantbio:Savant Bio',
    'Flowcode',
    'Melio',
    'Smartsheet',
    'Dataiku',
    'mavenclinic:Maven Clinic',
    'HeyGen',
    'ethoslife:Ethos Life',
    'cloverhealth:Clover Health',
    'StockX',
    'andurilindustries:Anduril Industries',
    'Implicit',
  ],
  ashby: [
    'Notion',
    'Ramp',
    'Linear',
    'OpenAI',
    'Replit',
    'Perplexity',
    'Vanta',
    'Mercury',
    'Supabase',
    'Plaid',
    'ElevenLabs',
    'Zapier',
    'Railway',
    '1Password',
    'Sentry',
    'claylabs:Clay Labs',
    'abnormal.ai:Abnormal AI',
    'moderntreasury:Modern Treasury',
    'Benchling',
    'Amplitude',
    'Snyk',
    'applied:Applied Intuition',
    'Meow',
    'lm-studio:LM Studio',
    'Glide',
    'Hex',
    'Starbridge',
    'Rogo',
    'Affiniti',
    'Tabs',
    'WHOOP',
    'Generalist',
    'videa.ai:Videa',
    'general-medicine:General Medicine',
    'LangChain',
    'Runpod',
    'Stedi',
    'Brigit',
    'Thumbtack',
    'ReadMe',
    'Render',
    'EngFlow',
    'Mindbody',
    'Clera',
    'clasp-group:Clasp',
    'airspace-intelligence.com:Air Space Intelligence',
    'SpruceID',
    'Quo',
  ],
}
export const sources = Object.entries(boards).flatMap(([type, names]) =>
  names.map((entry) => {
    const [name, company = name] = entry.split(':')
    const key = name.toLowerCase()
    return {
      key,
      type,
      company,
      url:
        type === 'ashby'
          ? 'https://api.ashbyhq.com/posting-api/job-board/' + key + '?includeCompensation=true'
          : 'https://boards-api.greenhouse.io/v1/boards/' + key + '/jobs?content=true',
    }
  }),
)
export function postingKey(url) {
  const base = String(url || '')
    .split(/[?#]/)[0]
    .replace(/\/(?:application\/?)?$/, '')
    .toLowerCase()
  const specific = String(url || '').match(/[?&](?:gh_jid|job_id|jobId|id|requisitionId)=([^&#]+)/i)?.[1]
  const greenhouse = base.match(
    /^https:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/[^/]+\/jobs\/(\d+)$/,
  )
  if (greenhouse) return 'greenhouse:' + greenhouse[1]
  // Some employer sites link the same Greenhouse job through their branded career page.
  if (/^\d+$/.test(specific) && /[?&]gh_jid=/i.test(url)) return 'greenhouse:' + specific
  return base + (specific ? '#' + specific : '')
}
export function fromAlert(input, jobs) {
  if (
    typeof input !== 'string' ||
    input.length > 1100 ||
    !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/[^\s<>"\\]*$/i.test(input)
  )
    return null
  const key = postingKey(input)
  const found = jobs.find((x) => postingKey(x.url) === key)
  return found ? { id: found.id, url: found.url } : { url: input }
}
