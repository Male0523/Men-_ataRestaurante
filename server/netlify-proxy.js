import { backendOrigin, proxyBackend } from './backend-proxy.js';

// Staging must never proxy without the server-side gate.
export async function handleNetlifyProxy(request, env, fetchImpl = fetch) {
  const token = env.STAGING_GATE_TOKEN;
  let origin;
  try {
    origin = backendOrigin(env.BACKEND_ORIGIN);
  } catch {
    return Response.json({ detail: 'Servicio no configurado.' }, { status: 503 });
  }
  if (typeof token !== 'string' || token.length < 32 || origin === new URL(request.url).origin) {
    return Response.json({ detail: 'Servicio no configurado.' }, { status: 503 });
  }
  return proxyBackend(request, origin, fetchImpl, token);
}
