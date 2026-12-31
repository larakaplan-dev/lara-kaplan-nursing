import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPracticeConfig } from './practiceConfig'

const env = {
  PRACTICE_NUMBER: '0012345',
  PRACTICE_PHONE: '000 000 0000',
  PRACTICE_CLINIC: 'Test Clinic: 1',
  PRACTICE_EMAIL: 'test@example.com',
  BANK_ACCOUNT_NAME: 'Test Account',
  BANK_NAME: 'Test Bank',
  BANK_ACCOUNT_NUMBER: '1234',
  BANK_BRANCH_CODE: '5678',
}

describe('getPracticeConfig', () => {
  beforeEach(() => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  })
  afterEach(() => vi.unstubAllEnvs())

  it('maps each env var to its field', () => {
    expect(getPracticeConfig()).toEqual({
      practice: { number: '0012345', phone: '000 000 0000', clinic: 'Test Clinic: 1', email: 'test@example.com' },
      banking: { accountName: 'Test Account', bank: 'Test Bank', accountNumber: '1234', branchCode: '5678' },
    })
  })

  it.each(Object.keys(env))('throws naming %s when it is blank', (name) => {
    vi.stubEnv(name, ' ')
    expect(() => getPracticeConfig()).toThrow(name)
  })
})
