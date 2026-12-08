import 'katex/dist/katex.min.css'
import { App } from './App'
import { tellError } from './cloud'
import { Gate } from './Gate'
import { gated } from './host'
import { Overlay } from './Overlay'
import './suite.css'
import './dot.css'
import './visuals/ui.css'
import './gate.css'

export const full = (page: string) => (page === 'overlay' ? <Overlay /> : gated ? <Gate /> : <App />)

if (gated) {
  addEventListener('error', (e) => tellError(e.error ?? e.message))
  addEventListener('unhandledrejection', (e) => tellError(e.reason))
}
