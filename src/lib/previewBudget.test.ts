import { describe, expect, test } from 'bun:test'
import { previewFps } from './previewBudget'

describe('launcher preview budget', () => {
  test('idle previews cap at 20 on integrated/low graphics and 30 on capable devices', () => {
    expect(previewFps(30, 'auto', false)).toBe(20)
    expect(previewFps(60, 'auto', false)).toBe(30)
    expect(previewFps(30, 'low', false)).toBe(20)
  })
  test('explicit high graphics and user interaction keep the existing configured cap', () => {
    expect(previewFps(60, 'high', false)).toBe(60)
    expect(previewFps(30, 'auto', true)).toBe(30)
    expect(previewFps(60, 'auto', true)).toBe(60)
  })
})
