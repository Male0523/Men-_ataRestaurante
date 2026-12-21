import { handleNetlifyProxy } from '../../server/netlify-proxy.js';

export default function backendProxy(request) {
  return handleNetlifyProxy(request, process.env);
}

export const config = {
  path: ['/api', '/api/*', '/api-auth', '/api-auth/*', '/media/*'],
};
