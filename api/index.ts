import type { IncomingMessage, ServerResponse } from 'http';
import { createApiApp } from '../server';

const app = createApiApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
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

  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
