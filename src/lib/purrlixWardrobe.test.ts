import { describe, expect, test } from 'bun:test'
import { purrlixCrashSteps } from './purrlixCrashGuide'
import {
  requestWardrobeSlot, requestWardrobeSkins, takeWardrobeSlot, takeWardrobeSelection, ZERO_ANGEL_ID, ZERO_ROBO_ID,
  LOCAL_WARDROBE, PURRLIX_CAPE_ID, PURRLIX_CROWN_ID, PURRLIX_BACKPACK_ID, PURRLIX_EMBER_ID, PURRLIX_PRISM_ID,
  launchBackpackPreference, launchCapePreference, launchCrownPreference, parseLocalLook, readLocalLook, toggleLocalItem, writeLocalLook,
} from './purrlixWardrobe'

const memoryStore = () => {
  const data = new Map<string, string>()
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) } }
}

describe('built-in Purrlix wardrobe', () => {
  test('persists each featured launcher-only cosmetic independently', () => {
    const wings = LOCAL_WARDROBE.find((item) => item.id === 'purrlix-jade-pinions')!
    const pet = LOCAL_WARDROBE.find((item) => item.id === 'purrlix-moon-moth')!
    const outfit = toggleLocalItem(toggleLocalItem({}, wings), pet)
    const store = memoryStore()
    expect(writeLocalLook('home', outfit, store)).toBe(true)
    expect(readLocalLook('home', store)).toEqual({back: wings.id, pet: pet.id})
    expect(launchBackpackPreference('home', store)).toBeUndefined()
  })

  test('keeps custom capes local and rejects a path', () => {
    const cape = 'local-cape:Blue-0011aaaa.png'
    expect(parseLocalLook({ cape }).cape).toBe(cape)
    expect(parseLocalLook({ cape: 'local-cape:../secret.png' }).cape).toBeUndefined()
    const store = { getItem: () => JSON.stringify({ cape }) }
    expect(launchCapePreference('one', store)).toBeUndefined()
  })
  test('keeps one recognized item per slot and migrates the old cape without exposing its name', () => {
    const original = { cape: 'millida', pet: PURRLIX_EMBER_ID, body: PURRLIX_PRISM_ID, head: PURRLIX_EMBER_ID, stranger: 'store-item' }
    expect(parseLocalLook(original)).toEqual({ cape: PURRLIX_CAPE_ID, pet: PURRLIX_EMBER_ID, body: PURRLIX_PRISM_ID })
  })

  test('selects the new option in the same slot and persists per local account', () => {
    const store = memoryStore()
    const prism = LOCAL_WARDROBE.find((item) => item.id === PURRLIX_PRISM_ID)!
    const next = toggleLocalItem({ body: 'purrlix-badge', pet: PURRLIX_EMBER_ID }, prism)
    expect(next).toEqual({ body: PURRLIX_PRISM_ID, pet: PURRLIX_EMBER_ID })
    expect(writeLocalLook('one', next, store)).toBe(true)
    expect(readLocalLook('one', store)).toEqual(next)
    expect(readLocalLook('two', store)).toEqual({})
    expect(toggleLocalItem(next, prism)).toEqual({ pet: PURRLIX_EMBER_ID })
  })

  test('launcher-only options do not change native equip, and removals stay explicitly off', () => {
    const store = memoryStore()
    const gameLook = { cape: PURRLIX_CAPE_ID, head: PURRLIX_CROWN_ID, back: PURRLIX_BACKPACK_ID }
    const look = { ...gameLook, body: PURRLIX_PRISM_ID, pet: PURRLIX_EMBER_ID }
    const assertGame = (cape: 'PURRLIX_PINK' | 'OFF' | undefined, equipment: boolean | undefined) => {
      expect(launchCapePreference('one', store)).toBe(cape)
      expect(launchCrownPreference('one', store)).toBe(equipment)
      expect(launchBackpackPreference('one', store)).toBe(equipment)
    }
    assertGame(undefined, undefined)
    expect(writeLocalLook('one', look, store)).toBe(true)
    assertGame('PURRLIX_PINK', true)
    expect(writeLocalLook('one', { body: PURRLIX_PRISM_ID }, store)).toBe(true)
    assertGame('OFF', false)
    expect(readLocalLook('one', store)).toEqual({ body: PURRLIX_PRISM_ID })
  })
})

test('local crash guide gives matching steps and handles unknown crashes', () => {
  expect(purrlixCrashSteps({kind:'missing_deps'}).join(' ')).toContain('missing mod')
  expect(purrlixCrashSteps({kind:'wrong_loader'}).join(' ')).toContain('Fabric')
  expect(purrlixCrashSteps({kind:'constructor'})).toEqual(purrlixCrashSteps({kind:undefined}))
})


test('featured tiles carry the selected slot to the wardrobe only once', () => {
  requestWardrobeSlot('back')
  expect(takeWardrobeSlot()).toBe('back')
  expect(takeWardrobeSlot()).toBeUndefined()
  expect(parseLocalLook({pet:'purrlix-sunfox', back:'purrlix-comet-pack'})).toEqual({pet:'purrlix-sunfox', back:'purrlix-comet-pack'})
})

test('Home previews the exact wing once and stores both separately from native equipment', () => {
  for (const itemId of [ZERO_ANGEL_ID, ZERO_ROBO_ID]) {
    requestWardrobeSlot('back', itemId)
    expect(takeWardrobeSelection()).toEqual({ slot: 'back', itemId })
    expect(takeWardrobeSelection()).toBeUndefined()
    const storage = memoryStore()
    expect(writeLocalLook('test', { back: itemId }, storage)).toBe(true)
    expect(readLocalLook('test', storage)).toEqual({ back: itemId })
    expect(launchBackpackPreference('test', storage)).toBeUndefined()
  }
})

test('Home Skins opens the skin tab only once without a cosmetic preview request', () => {
  requestWardrobeSlot('back', ZERO_ANGEL_ID)
  requestWardrobeSkins()
  expect(takeWardrobeSelection()).toEqual({ slot: 'skin' })
  expect(takeWardrobeSelection()).toBeUndefined()
})
