// Practice and banking details, read from server-only env vars.
// Never prefix these with NEXT_PUBLIC_: that would publish them in the JS bundle.
// Client components get them from usePracticeConfig().

export interface PracticeConfig {
  practice: { number: string; phone: string; clinic: string; email: string }
  banking: { accountName: string; bank: string; accountNumber: string; branchCode: string }
}

function required(name: string): string {
  const value = process.env[name]?.trim()
  // Fail loudly: a blank value would put an invoice out with no way to pay it.
  if (!value) throw new Error(`Missing required environment variable: ${name}`)
  return value
}

export function getPracticeConfig(): PracticeConfig {
  return {
    practice: {
      number: required('PRACTICE_NUMBER'),
      phone: required('PRACTICE_PHONE'),
      clinic: required('PRACTICE_CLINIC'),
      email: required('PRACTICE_EMAIL'),
    },
    banking: {
      accountName: required('BANK_ACCOUNT_NAME'),
      bank: required('BANK_NAME'),
      accountNumber: required('BANK_ACCOUNT_NUMBER'),
      branchCode: required('BANK_BRANCH_CODE'),
    },
  }
}
