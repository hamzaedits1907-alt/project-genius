import { expect, it } from 'vitest'
import { dress, undress, WORLDS } from './kit'

it('takes the design off a page again, so it can be changed', () => {
  for (const [name, w] of Object.entries(WORLDS)) for (const colour of Object.keys(w.colours)) {
    const html = '<header><h1>Çay</h1></header><script>1 < 2</script>'
    expect(undress(dress(html, name, colour))).toEqual({ html, world: name, colour })
  }
  expect(undress('<p>başka</p>')).toBeNull()
})
