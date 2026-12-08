import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/onest'
import { createRoot } from 'react-dom/client'
import './style.css'
import './motion.css'

// Each window loads only what it shows: the small ones stay small.
const page = location.hash.slice(1)
document.documentElement.dataset.page = page || 'app'
const root = createRoot(document.getElementById('root')!)
if (page === 'pet') void import('./Little').then(({ Little }) => root.render(<Little />))
else if (page === 'island') void import('./Island').then(({ Island }) => root.render(<Island />))
else void import('./full').then(({ full }) => root.render(full(page)))
