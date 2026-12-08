import 'katex/dist/katex.min.css'
import { App } from './App'
import { Overlay } from './Overlay'
import { Quick } from './Quick'
import './suite.css'
import './dot.css'
import './visuals/ui.css'

export const full = (page: string) => (page === 'overlay' ? <Overlay /> : page === 'quick' ? <Quick /> : <App />)
