import { proxyBackend } from '../server/backend-proxy.js';

export default {
  fetch(request) {
    return proxyBackend(request, process.env.BACKEND_ORIGIN, fetch, process.env.STAGING_GATE_TOKEN);
  },
};
