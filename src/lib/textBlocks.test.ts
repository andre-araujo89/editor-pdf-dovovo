import { describe, expect, it } from 'vitest'
import { buildBlocks, wrapText } from './textBlocks'
import type { TextBox } from './textSnap'

const box = (x: number, y: number, str: string, size = 12, extra: Partial<TextBox> = {}): TextBox => ({
  x,
  y,
  width: str.length * size * 0.5,
  height: size,
  chars: str.length,
  str,
  ...extra,
})

describe('buildBlocks', () => {
  it('junta linhas de um parágrafo e separa títulos e colunas', () => {
    const blocks = buildBlocks([
      box(50, 760, 'Título', 20, { bold: true }),
      box(50, 720, 'Primeira linha do'),
      box(50, 705, 'parágrafo de texto.'),
      box(50, 600, 'Outro bloco'),
      box(300, 600, 'Coluna'),
    ])
    expect(blocks.map((b) => b.text)).toEqual(['Título', 'Primeira linha do parágrafo de texto.', 'Outro bloco', 'Coluna'])
    expect(blocks[0].font.bold).toBe(true)
    expect(blocks[1].lineHeight).toBe(15)
    expect(blocks[1].lines).toHaveLength(2)
  })
  it('une trechos da mesma linha com espaço quando há distância', () => {
    const blocks = buildBlocks([box(50, 700, 'Nome:'), box(100, 700, 'José')])
    expect(blocks[0].text).toBe('Nome: José')
  })
})

describe('wrapText', () => {
  it('quebra por largura e respeita Enter', () => {
    const measure = (s: string) => s.length
    expect(wrapText('um dois três quatro\ncinco', measure, 9)).toEqual(['um dois', 'três', 'quatro', 'cinco'])
  })
})
