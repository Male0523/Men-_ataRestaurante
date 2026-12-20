const requestHeaders = ['accept', 'content-type', 'cookie', 'origin', 'x-csrftoken', 'x-requested-with'];
const responseHeaders = ['content-type', 'content-disposition', 'location', 'vary', 'retry-after'];

export function backendOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Invalid backend origin');
  }
  return url.origin;
}

export async function proxyBackend(request, originValue, fetchImpl = fetch) {
  let origin;
  try { origin = backendOrigin(originValue); } catch {
    return Response.json({ detail: 'Servicio no configurado.' }, { status: 503 });
  }
  const incoming = new URL(request.url);
  let path = incoming.pathname;
  if (path.startsWith('/api/__legacy_media/')) path = `/media/${path.slice('/api/__legacy_media/'.length)}`;
  if (!(path.startsWith('/api/') || path.startsWith('/media/dishes/')) ||
      (path.startsWith('/media/') && !['GET', 'HEAD'].includes(request.method))) {
    return new Response(null, { status: 404 });
  }
  const headers = new Headers();
  for (const name of requestHeaders) if (request.headers.has(name)) headers.set(name, request.headers.get(name));
  const options = { method: request.method, headers, redirect: 'manual', signal: AbortSignal.timeout(30000) };
  if (!['GET', 'HEAD'].includes(request.method) && request.body) {
    options.body = request.body;
    options.duplex = 'half';
  }
  try {
    const upstream = await fetchImpl(`${origin}${path}${incoming.search}`, options);
    const outgoing = new Headers({ 'cache-control': 'private, no-store' });
    for (const name of responseHeaders) if (upstream.headers.has(name)) outgoing.set(name, upstream.headers.get(name));
    for (const cookie of upstream.headers.getSetCookie()) outgoing.append('set-cookie', cookie);
    if (outgoing.has('location') && path.startsWith('/api/')) {
      const location = new URL(outgoing.get('location'), origin);
      if (location.origin !== origin) return new Response(null, { status: 502 });
      outgoing.set('location', `${location.pathname}${location.search}${location.hash}`);
    }
    return new Response([204, 205, 304].includes(upstream.status) || request.method === 'HEAD' ? null : upstream.body,
      { status: upstream.status, headers: outgoing });
  } catch {
    return Response.json({ detail: 'No fue posible conectar con el servicio.' }, { status: 502 });
  }
}
