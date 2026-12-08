import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/onest'
import 'katex/dist/katex.min.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Overlay } from './Overlay'
import { Quick } from './Quick'
import './style.css'
import './suite.css'
import './motion.css'
import './dot.css'
import './visuals/ui.css'

const page = location.hash.slice(1)
document.documentElement.dataset.page = page || 'app'
createRoot(document.getElementById('root')!).render(page === 'overlay' ? <Overlay /> : page === 'quick' ? <Quick /> : <App />)
