import { NextRequest, NextResponse } from 'next/server';
import {
  GenerateBatchBody,
  generateTestBatch,
} from '@/lib/generateTestServer';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as GenerateBatchBody;
    const { status, payload } = await generateTestBatch(body);
    return NextResponse.json(payload, { status });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Generate test error' },
      { status: 500 }
    );
  }
}
