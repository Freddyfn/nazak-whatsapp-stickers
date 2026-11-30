export function renderControlPanelHtml(): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Nazak — Panel de Control</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b1116;
      --card: #121c24;
      --border: #1e2d3a;
      --text: #e8eef2;
      --muted: #8aa0b2;
      --accent: #25d366;
      --accent-hover: #1fb857;
      --danger: #ef4444;
      --warn: #f59e0b;
      --info: #38bdf8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
    }
    .container {
      max-width: 1080px;
      margin: 0 auto;
      padding: 20px;
      display: grid;
      gap: 16px;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px 20px;
    }
    .brand h1 { margin: 0; font-size: 1.25rem; display: flex; align-items: center; gap: 10px; }
    .brand p { margin: 4px 0 0; color: var(--muted); font-size: 0.88rem; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 999px;
      font-weight: 600;
      font-size: 0.85rem;
      background: #1b2833;
      border: 1px solid var(--border);
    }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--muted); }
    .dot.connected { background: var(--accent); box-shadow: 0 0 8px var(--accent); }
    .dot.pairing, .dot.qr, .dot.starting, .dot.reconnecting { background: var(--warn); }
    .dot.error, .dot.logged_out { background: var(--danger); }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; }
    button {
      cursor: pointer;
      border: 1px solid var(--border);
      background: #1a2834;
      color: var(--text);
      padding: 9px 15px;
      border-radius: 10px;
      font-weight: 600;
      font-size: 0.9rem;
      transition: background 0.15s, opacity 0.15s;
    }
    button:hover:not(:disabled) { background: #223545; }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    button.primary { background: var(--accent); color: #052010; border-color: transparent; }
    button.primary:hover:not(:disabled) { background: var(--accent-hover); }
    button.danger { background: rgba(239, 68, 68, 0.15); color: #fca5a5; border-color: rgba(239, 68, 68, 0.35); }
    button.danger:hover:not(:disabled) { background: rgba(239, 68, 68, 0.25); }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
    }
    .stat {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px 16px;
    }
    .stat .label { color: var(--muted); font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em; }
    .stat .val { font-size: 1.45rem; font-weight: 700; margin-top: 4px; }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1.35fr;
      gap: 16px;
    }
    @media (max-width: 860px) { .two-col { grid-template-columns: 1fr; } }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .card h2 { margin: 0; font-size: 1.02rem; }
    .auth-box {
      background: #0d161d;
      border: 1px dashed var(--warn);
      border-radius: 12px;
      padding: 16px;
      text-align: center;
      display: none;
    }
    .auth-box.visible { display: block; }
    .pairing-code {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 2rem;
      font-weight: 800;
      letter-spacing: 0.14em;
      color: var(--accent);
      margin: 10px 0;
    }
    .qr-img { max-width: 220px; border-radius: 10px; background: #fff; padding: 8px; margin: 10px auto; display: block; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; }
    input {
      background: #0d151c;
      border: 1px solid var(--border);
      color: var(--text);
      padding: 9px 11px;
      border-radius: 9px;
      font-size: 0.9rem;
      flex: 1;
      min-width: 120px;
    }
    .allow-list { display: flex; flex-direction: column; gap: 8px; max-height: 280px; overflow-y: auto; }
    .allow-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      background: #0e161d;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 9px 12px;
      font-size: 0.9rem;
    }
    .allow-item small { color: var(--muted); display: block; font-size: 0.78rem; }
    .tag { font-size: 0.72rem; padding: 2px 7px; border-radius: 999px; background: #1e2d3a; color: var(--info); margin-left: 6px; }
    .logs {
      background: #080d11;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px;
      height: 360px;
      overflow-y: auto;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      font-size: 0.82rem;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .log-line { word-break: break-word; }
    .log-ts { color: #64748b; margin-right: 6px; }
    .log-sticker { color: #4ade80; }
    .log-warn { color: #fbbf24; }
    .log-error { color: #f87171; }
    .log-info { color: #cbd5e1; }
    .error-banner {
      display: none;
      background: rgba(239, 68, 68, 0.14);
      border: 1px solid rgba(239, 68, 68, 0.4);
      color: #fecaca;
      padding: 10px 14px;
      border-radius: 10px;
      font-size: 0.9rem;
    }
    .error-banner.visible { display: block; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="brand">
        <h1>🎵 Nazak <span class="pill"><span id="statusDot" class="dot"></span><span id="statusText">Detenido</span></span></h1>
        <p id="identityText">Bot: cargando... | Admin: cargando...</p>
      </div>
      <div class="actions">
        <button id="btnStart" class="primary">▶ Iniciar Bot</button>
        <button id="btnStop" class="danger" disabled>⏹ Detener</button>
        <button id="btnRestart" disabled>🔄 Reiniciar</button>
        <button id="btnReset">🗝️ Reiniciar sesión</button>
      </div>
    </header>

    <div id="errorBanner" class="error-banner"></div>

    <div id="authBox" class="auth-box">
      <div id="pairingSection" style="display:none">
        <strong>📱 Código de vinculación listo</strong>
        <div id="pairingCode" class="pairing-code">---- ----</div>
        <p style="margin:6px 0 10px;color:var(--muted);font-size:0.9rem">
          En WhatsApp del número del bot ve a <b>Dispositivos vinculados → Vincular dispositivo → Vincular con el número de teléfono</b>.
        </p>
        <button id="btnCopyCode">📋 Copiar código</button>
      </div>
      <div id="qrSection" style="display:none">
        <strong>📱 Escanea este código QR desde WhatsApp del bot</strong>
        <img id="qrImg" class="qr-img" alt="QR de vinculación" />
      </div>
    </div>

    <div class="grid">
      <div class="stat"><div class="label">Sound Stickers</div><div id="statSound" class="val">0</div></div>
      <div class="stat"><div class="label">Stickers Totales</div><div id="statTotal" class="val">0</div></div>
      <div class="stat"><div class="label">Bloqueados</div><div id="statBlocked" class="val">0</div></div>
      <div class="stat"><div class="label">Conectado desde</div><div id="statSince" class="val" style="font-size:1rem;padding-top:6px">—</div></div>
    </div>

    <div class="two-col">
      <section class="card">
        <h2>🛡️ Allowlist (Acceso al bot)</h2>
        <form id="allowForm" class="row">
          <input id="inputPhone" type="text" placeholder="+573001234567" required />
          <input id="inputLabel" type="text" placeholder="Nombre (ej. Amigo)" />
          <button type="submit" class="primary">+ Agregar</button>
        </form>
        <div id="allowList" class="allow-list"></div>
      </section>

      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <h2>📡 Monitor en vivo</h2>
          <span style="color:var(--muted);font-size:0.8rem">Últimos 200 eventos</span>
        </div>
        <div id="logsBox" class="logs"></div>
      </section>
    </div>
  </div>

  <script>
    const STATUS_LABELS = {
      stopped: 'Detenido',
      starting: 'Iniciando...',
      pairing: 'Esperando código',
      qr: 'Escanea QR',
      connected: 'Conectado',
      reconnecting: 'Reconectando...',
      logged_out: 'Sesión cerrada',
      error: 'Error',
    };

    const el = (id) => document.getElementById(id);
    let currentPairingCode = '';

    async function postJson(url, body) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error en la petición');
      return data;
    }

    function escapeHtml(text) {
      return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }

    function renderBotState(bot) {
      el('statusDot').className = 'dot ' + bot.status;
      el('statusText').textContent = STATUS_LABELS[bot.status] || bot.status;
      el('identityText').textContent = 'Bot: ' + (bot.botPhoneNumber ? '+' + bot.botPhoneNumber : 'QR (auto)') + '  |  Admin: +' + bot.adminPhoneNumber + '  |  Auth: ' + bot.authMethod;

      const isStopped = bot.status === 'stopped' || bot.status === 'logged_out' || bot.status === 'error';
      el('btnStart').disabled = !isStopped;
      el('btnStop').disabled = isStopped;
      el('btnRestart').disabled = isStopped;

      el('statSound').textContent = String(bot.soundStickersSent || 0);
      el('statTotal').textContent = String(bot.stickersSent || 0);
      el('statBlocked').textContent = String(bot.blockedCount || 0);
      el('statSince').textContent = bot.connectedSince
        ? new Date(bot.connectedSince).toLocaleTimeString()
        : '—';

      const errBanner = el('errorBanner');
      if (bot.lastError) {
        errBanner.textContent = '⚠️ ' + bot.lastError;
        errBanner.classList.add('visible');
      } else {
        errBanner.classList.remove('visible');
      }

      const authBox = el('authBox');
      const pairingSec = el('pairingSection');
      const qrSec = el('qrSection');
      if (bot.pairingCode) {
        currentPairingCode = bot.pairingCode;
        el('pairingCode').textContent = bot.pairingCode;
        pairingSec.style.display = 'block';
        qrSec.style.display = 'none';
        authBox.classList.add('visible');
      } else if (bot.qrDataUrl) {
        el('qrImg').src = bot.qrDataUrl;
        qrSec.style.display = 'block';
        pairingSec.style.display = 'none';
        authBox.classList.add('visible');
      } else {
        authBox.classList.remove('visible');
      }

      const logsBox = el('logsBox');
      const wasAtBottom = logsBox.scrollHeight - logsBox.clientHeight <= logsBox.scrollTop + 24;
      logsBox.innerHTML = (bot.logs || []).map((item) => {
        const time = new Date(item.ts).toLocaleTimeString();
        return '<div class="log-line log-' + item.level + '"><span class="log-ts">[' + time + ']</span>' + escapeHtml(item.message) + '</div>';
      }).join('');
      if (wasAtBottom) {
        logsBox.scrollTop = logsBox.scrollHeight;
      }
    }

    function renderAllowlist(users, adminPhone) {
      const listEl = el('allowList');
      listEl.innerHTML = users.map((u) => {
        const isAdmin = u.phone === adminPhone;
        const badge = isAdmin ? '<span class="tag">Admin</span>' : '';
        const removeBtn = isAdmin
          ? ''
          : '<button class="danger" data-remove="' + escapeHtml(u.phone) + '" style="padding:5px 10px;font-size:0.8rem">Quitar</button>';
        return '<div class="allow-item"><div><strong>+' + escapeHtml(u.phone) + '</strong>' + badge +
          '<small>' + escapeHtml(u.label || 'Sin etiqueta') + '</small></div>' + removeBtn + '</div>';
      }).join('');
    }

    async function refreshAll() {
      const res = await fetch('/api/status');
      const data = await res.json();
      renderBotState(data.bot);
      renderAllowlist(data.allowlist, data.bot.adminPhoneNumber);
    }

    el('btnStart').onclick = () => postJson('/api/bot/start').catch((e) => alert(e.message));
    el('btnStop').onclick = () => postJson('/api/bot/stop').catch((e) => alert(e.message));
    el('btnRestart').onclick = () => postJson('/api/bot/restart').catch((e) => alert(e.message));
    el('btnReset').onclick = () => {
      if (confirm('Esto borrará la sesión vinculada en auth_info y tendrás que volver a vincular el número. ¿Continuar?')) {
        postJson('/api/bot/reset-session', { confirm: true }).catch((e) => alert(e.message));
      }
    };
    el('btnCopyCode').onclick = () => {
      if (currentPairingCode) navigator.clipboard.writeText(currentPairingCode.replace(/-/g, ''));
    };

    el('allowForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const phone = el('inputPhone').value.trim();
      const label = el('inputLabel').value.trim();
      try {
        await postJson('/api/allowlist/add', { phone, label });
        el('inputPhone').value = '';
        el('inputLabel').value = '';
        await refreshAll();
      } catch (e) {
        alert(e.message);
      }
    };

    el('allowList').onclick = async (ev) => {
      const btn = ev.target.closest('[data-remove]');
      if (!btn) return;
      const phone = btn.getAttribute('data-remove');
      if (!confirm('¿Quitar a +' + phone + ' de la allowlist?')) return;
      try {
        await postJson('/api/allowlist/remove', { phone });
        await refreshAll();
      } catch (e) {
        alert(e.message);
      }
    };

    refreshAll();
    const es = new EventSource('/api/events');
    es.addEventListener('status', (ev) => {
      const payload = JSON.parse(ev.data);
      renderBotState(payload.bot);
      renderAllowlist(payload.allowlist, payload.bot.adminPhoneNumber);
    });
  </script>
</body>
</html>`;
}
