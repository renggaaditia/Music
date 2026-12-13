import { NextRequest, NextResponse } from 'next/server';
import { allowedCoverUrl } from '@/lib/share/coverHosts';

export const runtime = 'nodejs';

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Serves a song cover from this app's own address, so the lyrics card canvas
 * can read its pixels. Only covers from the YouTube image hosts are fetched.
 */
export async function GET(req: NextRequest) {
  const target = allowedCoverUrl(new URL(req.url).searchParams.get('url'));
  if (!target) return new NextResponse('Cover URL not allowed', { status: 400 });

  try {
    const upstream = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    const type = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !type.startsWith('image/')) {
      return new NextResponse('Cover not available', { status: 502 });
    }
    const body = await upstream.arrayBuffer();
    if (body.byteLength > MAX_BYTES) return new NextResponse('Cover too large', { status: 502 });
    return new NextResponse(body, {
      status: 200,
      headers: {
        'content-type': type,
        'cache-control': 'public, max-age=86400, s-maxage=604800, immutable',
      },
    });
  } catch {
    return new NextResponse('Cover not available', { status: 502 });
  }
}
