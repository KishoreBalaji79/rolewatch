import { build } from 'esbuild'
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
const load = (f) => readFile(f, 'utf8')
const encode = JSON.stringify
const profile = process.env.PRIVATE_PROFILE
  ? JSON.parse(await load(process.env.PRIVATE_PROFILE))
  : { owner: '', master: '' }
const host = (process.env.PAGES_URL || 'https://kishorebalaji79.github.io/rolewatch/').replace(
  /\/?$/,
  '/',
)
const buildOne = async (entry, options = {}) =>
  (
    await build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      write: false,
      target: 'es2020',
      format: 'iife',
      charset: 'utf8',
      legalComments: 'none',
      ...options,
    })
  ).outputFiles[0].text
const js = await buildOne('app.jsx', {
  define: {
    __PDFJS__: encode(host + 'pdf.min.mjs?compat=5.7.284'),
    __WORKER__: encode(host + 'pdf.worker.min.mjs?compat=5.7.284'),
  },
})
const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><base target="_blank"><style>' +
  (await load('style.css')) +
  '</style></head><body><div id="app"></div><div id="print"></div><script>' +
  js.replaceAll(/<\/script/gi, '<\\/script') +
  '</script></body></html>'
const server = await buildOne('server.mjs', {
  globalName: 'RolewatchBackend',
  define: {
    __HTML__: 'ROLEWATCH_HTML_',
    __OWNER__: encode(profile.owner),
    __BASE__: encode(profile.master),
  },
})
const entry =
  'function installRolewatch(){return RolewatchBackend.start()}\nfunction doGet(){return RolewatchBackend.home()}\nfunction getWorkspace(){return RolewatchBackend.workspace()}\nfunction saveWorkspace(p){return RolewatchBackend.update(p)}\nfunction refreshJobs(){return RolewatchBackend.refresh()}\nfunction hourlyRolewatch_(){return RolewatchBackend.scan()}\n'
await mkdir('out', { recursive: true })
const chunks = html.match(/[\s\S]{1,5000}/gu)
const code =
  entry +
  server +
  '\nvar ROLEWATCH_HTML_ = ' +
  chunks
    .map((s) => encode(s))
    .join('+\n')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029') +
  ';\n'
new Function(code)
await writeFile('out/Code.private.txt', code)
for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs'])
  await copyFile('node_modules/pdfjs-dist/legacy/build/' + name, 'out/' + name)
await copyFile('node_modules/pdfjs-dist/LICENSE', 'out/PDF-LICENSE.txt')
console.log('Prepared Google deployment under out/. Never publish the private build.')
