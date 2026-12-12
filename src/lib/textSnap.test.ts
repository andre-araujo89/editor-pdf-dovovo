import { describe, expect, it } from 'vitest'
import { snapToText, type TextBox } from './textSnap'

// Três linhas de 10 letras com 10 pt cada letra, fonte 10.
const boxes: TextBox[] = [700, 680, 660].map((y) => ({
  x: 100,
  y,
  width: 100,
  height: 10,
  chars: 10,
}))

describe('snapToText', () => {
  it('seleciona parte de uma linha, em letras inteiras', () => {
    const r = snapToText(boxes, [123, 703], [167, 703])
    expect(r).toHaveLength(1)
    expect(r[0][0][0]).toBe(120)
    expect(r[0][1][0]).toBe(170)
  })
  it('seleciona em fluxo por várias linhas', () => {
    const r = snapToText(boxes, [150, 703], [130, 663])
    expect(r.map(([a, b]) => [a[0], b[0]])).toEqual([
      [150, 200],
      [100, 200],
      [100, 130],
    ])
  })
  it('não devolve nada fora do texto', () => {
    expect(snapToText(boxes, [300, 500], [400, 520])).toEqual([])
  })
})
