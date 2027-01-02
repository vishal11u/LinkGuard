import type { IncomingMessage, ServerResponse } from 'http';
import { createApiApp } from '../server.js';

let cachedApp: ReturnType<typeof createApiApp> | null = null;

function getApp() {
  if (!cachedApp) {
    cachedApp = createApiApp();
  }
  return cachedApp;
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const rawUrl = req.url ?? '/';
    const [pathname, search = ''] = rawUrl.split('?');
    const params = new URLSearchParams(search);
    const rewrittenPath = params.get('__lg_path');

    if (rewrittenPath !== null) {
      params.delete('__lg_path');
      const cleanSubpath = rewrittenPath.replace(/^\/+/, '');
      const restQuery = params.toString();
      req.url = `/api/${cleanSubpath}${restQuery ? `?${restQuery}` : ''}`;
    } else if (pathname === '/api/index' || pathname === '/api') {
      req.url = `/api${search ? `?${search}` : ''}`;
    }

    const app = getApp();
    return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    console.error('LinkGuard Vercel API handler failed:', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Server initialization failed.' }));
  }
}
