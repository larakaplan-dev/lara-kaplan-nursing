import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { randomBytes } from 'node:crypto'
import { encryptSecret, decryptSecret } from '../tokenCrypto'

const KEY = randomBytes(32).toString('base64')
let saved: string | undefined

beforeEach(() => { saved = process.env.TOKEN_ENCRYPTION_KEY; process.env.TOKEN_ENCRYPTION_KEY = KEY })
afterEach(() => { process.env.TOKEN_ENCRYPTION_KEY = saved })

describe('tokenCrypto', () => {
  it('round-trips a secret without leaving it readable in the ciphertext', () => {
    const cipher = encryptSecret('refresh-token-abc')
    expect(cipher).not.toContain('refresh-token-abc')
    expect(decryptSecret(cipher)).toBe('refresh-token-abc')
  })

  it('uses a fresh IV so the same secret encrypts differently each time', () => {
    expect(encryptSecret('same')).not.toBe(encryptSecret('same'))
  })

  it('rejects tampered ciphertext', () => {
    const cipher = encryptSecret('secret')
    const buf = Buffer.from(cipher, 'base64')
    buf[buf.length - 1] ^= 1
    expect(() => decryptSecret(buf.toString('base64'))).toThrow()
  })

  it('rejects ciphertext made with a different key', () => {
    const cipher = encryptSecret('secret')
    process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64')
    expect(() => decryptSecret(cipher)).toThrow()
  })

  it('fails loudly when the key is missing or the wrong length', () => {
    delete process.env.TOKEN_ENCRYPTION_KEY
    expect(() => encryptSecret('x')).toThrow(/TOKEN_ENCRYPTION_KEY/)
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.from('short').toString('base64')
    expect(() => encryptSecret('x')).toThrow(/TOKEN_ENCRYPTION_KEY/)
  })
})
