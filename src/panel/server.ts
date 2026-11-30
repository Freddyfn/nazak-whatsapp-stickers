import http from 'node:http';
import type { AppConfig } from '../config.js';
import type { AllowlistStore } from '../storage/allowlist.js';
import type { BotController } from '../whatsapp/bot.js';
import { renderControlPanelHtml } from './ui.js';

export interface PanelServerOptions {
  config: AppConfig;
  allowlist: AllowlistStore;
  bot: BotController;
}

export interface PanelServerHandle {
  server: http.Server;
  url: string;
  close: () => Promise<void>;
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 64 * 1024) {
      throw new Error('Payload demasiado grande.');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function isAllowedLocalOrigin(req: http.IncomingMessage): boolean {
  const host = req.headers.host ?? '';
  if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host)) {
    return false;
  }
  const origin = req.headers.origin;
  if (origin && !/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(origin)) {
    return false;
  }
  const fetchSite = req.headers['sec-fetch-site'];
  if (typeof fetchSite === 'string' && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return false;
  }
  return true;
}

export async function startControlPanelServer({
  config,
  allowlist,
  bot,
}: PanelServerOptions): Promise<PanelServerHandle> {
  const html = renderControlPanelHtml();
  const sseClients = new Set<http.ServerResponse>();

  const broadcastState = () => {
    const payload = `event: status\ndata: ${JSON.stringify({
      bot: bot.getStatus(),
      allowlist: allowlist.listUsers(),
    })}\n\n`;

    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const unsubscribeBot = bot.subscribe(() => {
    broadcastState();
  });

  const keepAliveTimer = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(': ping\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 15_000);

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const urlPath = (req.url ?? '/').split('?')[0];

    if (!isAllowedLocalOrigin(req)) {
      sendJson(res, 403, { error: 'Origen no autorizado.' });
      return;
    }

    try {
      if (method === 'GET' && urlPath === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (method === 'GET' && urlPath === '/api/status') {
        sendJson(res, 200, {
          bot: bot.getStatus(),
          allowlist: allowlist.listUsers(),
        });
        return;
      }

      if (method === 'GET' && urlPath === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        sseClients.add(res);
        res.write(
          `event: status\ndata: ${JSON.stringify({
            bot: bot.getStatus(),
            allowlist: allowlist.listUsers(),
          })}\n\n`
        );
        req.on('close', () => {
          sseClients.delete(res);
        });
        return;
      }

      if (method === 'POST' && urlPath === '/api/bot/start') {
        await bot.start();
        sendJson(res, 200, { ok: true, status: bot.getStatus().status });
        return;
      }

      if (method === 'POST' && urlPath === '/api/bot/stop') {
        await bot.stop();
        sendJson(res, 200, { ok: true, status: bot.getStatus().status });
        return;
      }

      if (method === 'POST' && urlPath === '/api/bot/restart') {
        await bot.restart();
        sendJson(res, 200, { ok: true, status: bot.getStatus().status });
        return;
      }

      if (method === 'POST' && urlPath === '/api/bot/reset-session') {
        const body = await readJsonBody(req);
        if (body.confirm !== true) {
          sendJson(res, 400, { error: 'Confirmación requerida.' });
          return;
        }
        await bot.resetSession();
        sendJson(res, 200, { ok: true, status: bot.getStatus().status });
        return;
      }

      if (method === 'POST' && urlPath === '/api/allowlist/add') {
        const body = await readJsonBody(req);
        const phone = typeof body.phone === 'string' ? body.phone : '';
        const label = typeof body.label === 'string' ? body.label : undefined;
        const result = await allowlist.addUser(phone, config.adminPhoneNumber, label);
        broadcastState();
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (method === 'POST' && urlPath === '/api/allowlist/remove') {
        const body = await readJsonBody(req);
        const phone = typeof body.phone === 'string' ? body.phone : '';
        const result = await allowlist.removeUser(phone);
        if (!result.removed) {
          sendJson(res, 400, { error: result.reason ?? 'No se pudo eliminar.' });
          return;
        }
        broadcastState();
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      sendJson(res, 404, { error: 'Ruta no encontrada' });
    } catch (err) {
      sendJson(res, 400, {
        error: err instanceof Error ? err.message : 'Error inesperado en el servidor del panel',
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.panelPort, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : config.panelPort;
  const url = `http://127.0.0.1:${actualPort}`;

  return {
    server,
    url,
    async close() {
      clearInterval(keepAliveTimer);
      unsubscribeBot();
      for (const client of sseClients) {
        try {
          client.end();
        } catch {
          // Ignore close errors.
        }
      }
      sseClients.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}
