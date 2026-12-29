const test = require('node:test')
const assert = require('node:assert/strict')
const { sanear, PADRAO } = require('../electron/settings')

test('sem arquivo: CD Case com letra', () => {
  assert.equal(sanear(null).skin, 'cd-case')
  assert.equal(sanear(null).showLyrics, true)
})

test('settings.json da época do orbe: cai no CD Case e guarda o resto', () => {
  const s = sanear({ skin: 'orb', orbStyle: 'sigil', visibleLines: 5, cdVariant: 'rosa' })
  assert.equal(s.skin, 'cd-case')
  assert.equal('orbStyle' in s, false)
  assert.equal(s.visibleLines, 5)
  assert.equal(s.cdVariant, 'rosa')
})

test('skin e disco: só os que existem', () => {
  assert.equal(sanear({ skin: 'lyrics' }).skin, 'lyrics')
  assert.equal(sanear({ skin: 'toString' }).skin, PADRAO.skin)
  assert.equal(sanear({ cdVariant: 'ouro' }).cdVariant, 'holo')
})
