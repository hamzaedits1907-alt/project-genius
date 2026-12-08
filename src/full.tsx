import 'katex/dist/katex.min.css'
import { App } from './App'
import { Overlay } from './Overlay'
import './suite.css'
import './dot.css'
import './visuals/ui.css'

export const full = (page: string) => (page === 'overlay' ? <Overlay /> : <App />)
