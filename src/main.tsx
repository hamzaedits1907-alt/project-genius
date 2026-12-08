import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/onest'
import { isTauri } from '@tauri-apps/api/core'
import { createRoot } from 'react-dom/client'
import './style.css'
import './motion.css'

const inApp = isTauri() && import.meta.env.VITE_WEB !== '1'
if (inApp) void import('./native').then((m) => m.likeAProgram())

// Each window loads only what it shows: the small ones stay small.
// On the web the part behind # can be anything, a sign-in link for example.
const page = inApp ? location.hash.slice(1) : location.pathname.startsWith('/admin') ? 'admin' : ''
document.documentElement.dataset.page = page || 'app'
const root = createRoot(document.getElementById('root')!)
if (page === 'pet') void import('./Little').then(({ Little }) => root.render(<Little />))
else if (page === 'island') void import('./Island').then(({ Island }) => root.render(<Island />))
else if (page === 'admin') void import('./Admin').then(({ Admin }) => root.render(<Admin />))
else void import('./full').then(({ full }) => root.render(full(page)))
