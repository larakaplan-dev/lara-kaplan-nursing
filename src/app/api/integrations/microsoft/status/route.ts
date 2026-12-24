import { NextResponse } from 'next/server'
import { getConnectionStatus } from '@/lib/graph/connection'

export async function GET() {
  return NextResponse.json(await getConnectionStatus())
}
