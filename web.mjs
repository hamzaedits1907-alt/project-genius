// Puts the website together: the page about Iris, and Iris itself under /app.
import { execSync } from 'node:child_process'
import { cpSync, rmSync, writeFileSync } from 'node:fs'

rmSync('dist-web', { recursive: true, force: true })
execSync('npx vite build --base=/app/ --outDir dist-web/app', { stdio: 'inherit', env: { ...process.env, VITE_WEB: '1' } })
cpSync('site', 'dist-web', { recursive: true })
writeFileSync('dist-web/_redirects', '/app/* /app/index.html 200\n/admin /app/index.html 200\n/admin/* /app/index.html 200\n')
const all = "  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  Strict-Transport-Security: max-age=31536000\n"
const app = "  X-Frame-Options: DENY\n  Permissions-Policy: camera=(), geolocation=(), payment=()\n  Cache-Control: no-cache\n  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://mkfcqdpuujnkikiwibgo.supabase.co https://*.wikimedia.org; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'\n"
// Small apps run in here, with rules of their own and no way to anything of Iris.
const mini = "  X-Frame-Options: SAMEORIGIN\n  Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts\n"
// Headers of every rule that fits are added up, so the page of the small apps must not fall under the strict one.
writeFileSync('dist-web/_headers', `/*\n${all}\n/app/\n${app}\n/app/index.html\n${app}\n/app\n${app}\n/admin\n${app}\n/admin/*\n${app}\n/app/mini.html\n${mini}\n/app/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`)
