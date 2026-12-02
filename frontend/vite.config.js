import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function localAnalyticsPage() {
  const restrict = server => {
    server.middlewares.use((request, response, next) => {
      let path;
      try { path = decodeURIComponent(request.url.split('?')[0]).replace(/\/{2,}/g, '/').replace(/\/$/, '').toLowerCase(); }
      catch { return next(); }
      if (!['/dashboard/visitor-analytics', '/api/admin/visitor-analytics'].includes(path)) return next();
      const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress);
      if (loopback && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(request.headers.host || '')) {
        response.setHeader('Cache-Control', 'private, no-store');
        return next();
      }
      response.writeHead(403).end('Visitor analytics requires private access.');
    });
  };
  return { name: 'local-visitor-analytics', configureServer: restrict, configurePreviewServer: restrict };
}

export default defineConfig(async ({ mode }) => {
  const cloudflarePlugins = mode === 'cloudflare'
    ? [(await import('@cloudflare/vite-plugin')).cloudflare()]
    : [];

  return {
    plugins: [react(), ...(mode === 'cloudflare' ? cloudflarePlugins : [localAnalyticsPage()])],
    ...(mode === 'cloudflare' ? { define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('/api') } } : {}),
    build: { commonjsOptions: { include: [/node_modules/, /backend/] } },
    server: {
      proxy: { '/api': 'http://localhost:3000' },
    },
  };
});
