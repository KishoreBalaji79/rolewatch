# Rolewatch

Rolewatch is a single-user job inbox with an owner-only Google Apps Script backend and a GitHub Pages sign-in page. The public repository contains source and static assets. It should never contain job data, applicant details, generated Google code, authentication credentials, or private build output.

## How it works

- Google restricts the web app to the deploying account. The server checks the active Google identity against the effective identity and the optional private owner setting before serving any workspace or handling account changes.
- An hourly Google time trigger queries configured public Greenhouse and Ashby boards. The scanner uses publication dates, drops known postings older than 30 days and sorts undated entries last. This is a rolling shortlist, not full coverage of the US market. Remote jobs must include evidence of US eligibility in the location data. Employer IDs can change. Check the monitor for failed boards.
- Compressed records live in Apps Script Properties. Concurrent edits use version checks. A failed refresh keeps earlier records. A full outage fails the trigger. Google quotas apply. The app supports manual refresh with a two-minute cooldown.
- The editor ranks skills and bullets from the master résumé within their original sections. Manual edits are stored separately for each job. Use Highlight React, Draft a summary, Best bullets, Compare skills, Shorten it, Replace X with Y, Remove summary, or Reset. Unsupported requests can use a compatible on-device model when available. The ChatGPT brief is copied or downloaded only on request. Always verify the final document.
- Select **Since review** in Date posted to show jobs first seen after the last inbox checkpoint. Mark inbox reviewed sets that checkpoint across all filters. The last check time refers to when the scan finished. Job monitor shows manual and hourly checks separately, including earlier results kept during a failed scan.
- Add a job manually for sources outside the configured boards. Open posting visits the employer. Mark applied is a manual tracking action. No credentials or applications are submitted to employers.
- A posting link in the `posting` URL parameter selects an existing job or prefills an unsaved entry with the supplied public data. It never writes on navigation. Keep personal details out of URLs.
- Hiring contacts are extracted from job text. A recruiting address must be accompanied by an invitation to contact the hiring team. Automated senders, fraud, support and accommodation contacts are filtered out. Check the evidence, saved recipient and draft before opening email. LinkedIn search results are leads and do not establish hiring responsibility. No LinkedIn login or message is automated.
- A ChatGPT notification task can independently watch the same kinds of openings without access to this private database. Its coverage and timing can differ. It is configured in ChatGPT, not in this repository.

## Build and test

Use Node 22.16+ and run `npm ci`, `npm run build`, then `npm test`. Tests exercise the bundled server with simulated Google services and ATS fixtures. Use a separate Apps Script project for real integration tests.

For personal configuration set `PRIVATE_PROFILE` to a local JSON file outside this checkout with an owner email in `owner` and an optional plain-text starting résumé in `master`. Set `PAGES_URL` to your public Pages base URL. Keep the private file and the entire out directory outside source control. Run the same build and tests with those variables set.

## Deploy

1. Use a new Apps Script project under the owner's Google account. Copy the generated out/Code.private.txt into Code.gs, save and run installRolewatch. Authorize access to the owner identity, outbound public job board requests and the hourly time trigger. Verify the execution log. A repeat installation reuses the existing trigger.
2. Deploy as a web app executing as the deploying account with access set to **Only myself**. Keep the script project private. Never use anonymous access. Verify a different Google account cannot access it.
3. Replace the deployment marker in signin.template.html with the Google web app /exec URL to create index.html. Publish only the sign-in page and static dependencies using Pages. Copy the two PDF.js compatibility modules and their license from out to the public root when updating PDF.js. No account information belongs in the sign-in page.
4. After a server edit, rebuild, test, paste the new private bundle, and update the Google deployment to a new version. Changing GitHub source alone does not update the protected backend.

## Data and operations

Uploaded files are parsed in the browser. Only the text you save is persisted. Use a text-based PDF, DOCX, Markdown or TXT. Verify the imported layout. Use Word for an editable résumé, PDF for a one-click Letter-size file with selectable text, Print for system fonts and additional scripts, or TXT for plain text. The direct PDF exporter uses standard Helvetica and prompts you to print if any characters fall outside its font coverage. Back up your private job tracker with the CSV and JSON downloads in Job monitor. For mobile alerts, enable ChatGPT notifications on your phone. Review failed triggers and storage use in Apps Script. The app limits compressed profile size to allow room for an atomic update.

