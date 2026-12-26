export function isSafeUpstreamUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    return false;
  }
  if (
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return false;
  }

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return false;
    }
  }
  return true;
}

export function rewriteM3u8Playlist(playlistText, baseUrl, workerBaseUrl) {
  const prefix = `${workerBaseUrl.replace(/\/+$/, '')}/?url=`;
  return String(playlistText || '')
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/gi, (_match, uriVal) => {
          try {
            const resolved = new URL(uriVal, baseUrl).toString();
            if (!isSafeUpstreamUrl(resolved)) return `URI="${uriVal}"`;
            return `URI="${prefix}${encodeURIComponent(resolved)}"`;
          } catch {
            return `URI="${uriVal}"`;
          }
        });
      }
      try {
        const resolved = new URL(trimmed, baseUrl).toString();
        if (!isSafeUpstreamUrl(resolved)) return line;
        return `${prefix}${encodeURIComponent(resolved)}`;
      } catch {
        return line;
      }
    })
    .join('\n');
}

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range, Accept',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type',
    ...extra
  };
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders({ 'Access-Control-Max-Age': '86400' }) });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' })
      });
    }

    const reqUrl = new URL(request.url);
    if (reqUrl.searchParams.get('health') === '1' || reqUrl.pathname === '/health') {
      return new Response(
        JSON.stringify({ ok: true, service: 'kinovault-live-proxy' }),
        {
          status: 200,
          headers: corsHeaders({
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store'
          })
        }
      );
    }

    const targetUrl = reqUrl.searchParams.get('url') || '';
    if (!isSafeUpstreamUrl(targetUrl)) {
      return new Response(JSON.stringify({ error: 'Invalid or restricted stream URL.' }), {
        status: 400,
        headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' })
      });
    }

    const upstreamHeaders = new Headers({
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: '*/*'
    });
    const range = request.headers.get('Range');
    if (range) upstreamHeaders.set('Range', range);

    let upstream;
    try {
      upstream = await fetch(targetUrl, {
        method: request.method,
        headers: upstreamHeaders,
        redirect: 'follow'
      });
    } catch {
      return new Response(JSON.stringify({ error: 'Unable to reach upstream live stream.' }), {
        status: 502,
        headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' })
      });
    }

    const finalUrl = upstream.url || targetUrl;
    if (!isSafeUpstreamUrl(finalUrl)) {
      return new Response(JSON.stringify({ error: 'Blocked redirect target.' }), {
        status: 403,
        headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' })
      });
    }

    if (!upstream.ok && upstream.status !== 206) {
      return new Response(JSON.stringify({ error: `Upstream returned HTTP ${upstream.status}` }), {
        status: upstream.status,
        headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' })
      });
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const isM3u8 = /mpegurl|m3u8/i.test(contentType) || /\.m3u8(\?|$)/i.test(finalUrl);

    if (isM3u8 && request.method === 'GET') {
      const text = await upstream.text();
      const workerOrigin = `${reqUrl.origin}${reqUrl.pathname === '/' ? '' : reqUrl.pathname}`;
      const rewritten = rewriteM3u8Playlist(text, finalUrl, workerOrigin);
      return new Response(rewritten, {
        status: 200,
        headers: corsHeaders({
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Cache-Control': 'no-store'
        })
      });
    }

    const passthrough = corsHeaders({
      'Content-Type': contentType,
      'Cache-Control': 'no-store'
    });
    const contentLength = upstream.headers.get('content-length');
    const contentRange = upstream.headers.get('content-range');
    if (contentLength) passthrough['Content-Length'] = contentLength;
    if (contentRange) passthrough['Content-Range'] = contentRange;

    return new Response(upstream.body, {
      status: upstream.status,
      headers: passthrough
    });
  }
};
