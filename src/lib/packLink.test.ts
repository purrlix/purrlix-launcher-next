import { describe, expect, test } from 'bun:test'
import { millidaPackCode } from './packLink'

describe('millidaPackCode', () => {
  test.each([
    ['https://purrlix-services.invalid/p/YQPPAYWG', 'YQPPAYWG'],
    ['purrlix-services.invalid/p/yqppaywg/', 'YQPPAYWG'],
    ['https://purrlix-services.invalid/p/YQPP-AYWG?from=tg#x', 'YQPPAYWG'],
    ['  yqpp-aywg ', 'YQPPAYWG'],
  ])('%s is a Millida pack, opened by code', (text, code) => {
    expect(millidaPackCode(text)).toBe(code)
  })

  test.each([
    'https://example.org/pack/pack.toml',
    'https://purrlix-services.invalid/p/YQPPAYWG/pack.toml',
    'https://purrlix-services.invalid/play/YQPPAYWG',
    'https://evil.example/p/YQPPAYWG',
    'YQPPAYW0',
    '',
  ])('%s stays a packwiz link', (text) => {
    expect(millidaPackCode(text)).toBeNull()
  })
})
