import type { AppConfig } from '../config.js';
import type { AllowlistStore } from '../storage/allowlist.js';
import type { PendingMediaStore } from '../storage/pendingMedia.js';
import { extractPhonesFromVCard, formatPhoneDisplay, normalizePhoneDigits } from '../utils/phone.js';

export interface CommandContext {
  text: string;
  senderPhone: string;
  isAdmin: boolean;
  botPhoneNumber?: string;
  quotedVCard?: string;
  attachedVCard?: string;
  config: AppConfig;
  allowlist: AllowlistStore;
  pendingMedia: PendingMediaStore;
}

export interface CommandResult {
  handled: boolean;
  replyText?: string;
}

function buildHelpMessage(isAdmin: boolean, config: AppConfig): string {
  const lines = [
    '*🤖 Nazak — Stickers con Audio*',
    '',
    '*Uso rápido:*',
    '• Envía un *video* → te devuelvo el sticker animado con su audio (máx. 5s por defecto, 1:1).',
    '• Envía una *imagen* + `!audio` → luego mandas nota de voz o MP3 (hasta 10s).',
    '• Responde a cualquier *video, imagen o sticker* con una *nota de voz/audio* → los combino en un Sound Sticker.',
    '• Envía un *sticker existente* al chat → queda listo para que le pegues un audio encima (se cancela en 1 min si no mandas audio).',
    '',
    '*Opciones en la descripción (caption) del video/imagen:*',
    '• `1:1` o `crop` — recorte cuadrado centrado *(por defecto)*',
    '• `arriba` / `abajo` / `izq` / `der` — mover zona de recorte',
    '• `zoom 1.5` — acercar antes de recortar',
    '• `blur` — video completo sin cortar, con fondo difuminado',
    '• `fit` — video completo sin cortar, con fondo transparente/negro',
    '• `0:03 5s` o `3-8` — elegir segundo inicial y duración (hasta 10s)',
    '• `max` o `!max` — usar el límite máximo de WhatsApp (10s y hasta ~995 KB)',
    '• `sin audio` — sticker animado normal sin sonido',
    '• `!audio` — usar el video/foto pero esperar otro audio tuyo',
    '• `vol 1.8` / `boost` — subir o bajar volumen del audio',
    '• `rapido` / `lento` / `vel 1.3` — velocidad de video y audio',
    '• `espejo` — voltear horizontalmente',
    '• `arriba: "texto"` / `abajo: "texto"` — texto estilo meme',
    '• `fps 10` — reducir FPS si el video es muy pesado',
    '',
    `*Comandos:* \`!ayuda\`, \`!estado\`, \`!pack Nombre | Autor\`, \`!cancelar\``,
    `Pack por defecto: *${config.stickerPackName}* (${config.stickerAuthor})`,
  ];

  if (isAdmin) {
    lines.push(
      '',
      '*Comandos de Admin (solo tú):*',
      '• `!admin` — abrir menú de administración',
      '• `!admin agregar +573001234567 Nombre` — dar acceso',
      '• `!admin quitar +573001234567` — quitar acceso',
      '• `!admin lista` — ver números autorizados',
      '_(También funcionan `!permitir`, `!quitar`, `!lista`, o compartir/responder una tarjeta de contacto)_'
    );
  }

  return lines.join('\n');
}

function buildAdminHelpMessage(): string {
  return [
    '*🛡️ Panel Admin de Nazak (solo tú)*',
    '',
    '• `!admin agregar +573001234567 Nombre` — agregar persona a la allowlist',
    '• `!admin quitar +573001234567` — quitar acceso',
    '• `!admin lista` — ver lista de autorizados',
    '• `!admin estado` — ver resumen del bot y allowlist',
    '',
    '💡 _Tip: también puedes compartir o responder a una tarjeta de contacto escribiendo `!admin agregar`._',
  ].join('\n');
}

function extractTargetPhone(argsText: string, vcard?: string): { phone?: string; label?: string } {
  if (vcard) {
    const phones = extractPhonesFromVCard(vcard);
    if (phones.length > 0) {
      const fnMatch = vcard.match(/^FN:(.+)$/im);
      return {
        phone: phones[0],
        label: argsText.trim() || fnMatch?.[1]?.trim(),
      };
    }
  }

  const trimmed = argsText.trim();
  if (!trimmed) return {};

  // Match leading phone pattern such as "+57 300 000 0000", "+52-55-0000-0000", or "573000000000"
  const phoneMatch = trimmed.match(/^([+\d][\d\s().-]{6,22}\d)(?:\s+(.*))?$/);
  if (!phoneMatch) return {};

  const digits = normalizePhoneDigits(phoneMatch[1]);
  if (digits.length < 8) return {};
  return {
    phone: digits,
    label: phoneMatch[2]?.trim() || undefined,
  };
}

async function executeAllowAdd(ctx: CommandContext, argsText: string, usageCmd: string): Promise<CommandResult> {
  if (!ctx.isAdmin) {
    return { handled: true, replyText: '⛔ Solo el administrador principal puede modificar la allowlist.' };
  }
  const target = extractTargetPhone(argsText, ctx.attachedVCard ?? ctx.quotedVCard);
  if (!target.phone) {
    return {
      handled: true,
      replyText: `Uso: \`${usageCmd} +573001234567 Nombre\`\nTambién puedes responder a una tarjeta de contacto con \`${usageCmd}\`.`,
    };
  }

  const res = await ctx.allowlist.addUser(target.phone, ctx.senderPhone, target.label);
  const display = formatPhoneDisplay(res.entry.phone);
  return {
    handled: true,
    replyText: res.added
      ? `✅ Agregado a la allowlist: *${display}*${res.entry.label ? ` (${res.entry.label})` : ''}`
      : `ℹ️ *${display}* ya estaba en la allowlist${res.entry.label ? ` (${res.entry.label})` : ''}.`,
  };
}

async function executeAllowRemove(ctx: CommandContext, argsText: string, usageCmd: string): Promise<CommandResult> {
  if (!ctx.isAdmin) {
    return { handled: true, replyText: '⛔ Solo el administrador principal puede modificar la allowlist.' };
  }
  const target = extractTargetPhone(argsText, ctx.attachedVCard ?? ctx.quotedVCard);
  if (!target.phone) {
    return { handled: true, replyText: `Uso: \`${usageCmd} +573001234567\`` };
  }

  const res = await ctx.allowlist.removeUser(target.phone);
  return {
    handled: true,
    replyText: res.removed
      ? `🗑️ Eliminado de la allowlist: *${formatPhoneDisplay(res.phone)}*`
      : `⚠️ ${res.reason ?? 'No se pudo quitar ese número.'}`,
  };
}

function executeAllowList(ctx: CommandContext): CommandResult {
  if (!ctx.isAdmin) {
    return { handled: true, replyText: '⛔ Solo el administrador principal puede ver la allowlist.' };
  }
  const users = ctx.allowlist.listUsers();
  const lines = users.map((u, idx) => {
    const role = ctx.allowlist.isAdmin(u.phone) ? ' *(Admin)*' : '';
    const label = u.label ? ` — ${u.label}` : '';
    return `${idx + 1}. ${formatPhoneDisplay(u.phone)}${label}${role}`;
  });
  return {
    handled: true,
    replyText: `*📋 Lista de acceso (${users.length}):*\n${lines.join('\n')}`,
  };
}

export async function handleTextCommand(ctx: CommandContext): Promise<CommandResult> {
  const raw = ctx.text.trim();
  if (!raw && !ctx.attachedVCard) {
    return { handled: false };
  }

  const commandToken = raw.split(/\s+/)[0]?.toLowerCase() ?? '';
  const argsText = raw.slice(commandToken.length).trim();

  if (commandToken === '!ayuda' || commandToken === '!help' || commandToken === '!menu' || commandToken === '/start') {
    return { handled: true, replyText: buildHelpMessage(ctx.isAdmin, ctx.config) };
  }

  if (commandToken === '!estado' || commandToken === '!ping' || commandToken === '!status') {
    const pref = ctx.allowlist.getPackPreference(ctx.senderPhone);
    const packName = pref?.packName ?? ctx.config.stickerPackName;
    const author = pref?.author ?? ctx.config.stickerAuthor;
    const usersCount = ctx.allowlist.listUsers().length;
    return {
      handled: true,
      replyText: [
        '*✅ Bot activo y listo*',
        `• Tu rol: ${ctx.isAdmin ? 'Admin' : 'Autorizado'} (${formatPhoneDisplay(ctx.senderPhone)})`,
        `• Tu pack actual: *${packName}* | ${author}`,
        `• Usuarios en allowlist: ${usersCount}`,
      ].join('\n'),
    };
  }

  if (commandToken === '!cancelar' || commandToken === '!cancel') {
    const cleared = ctx.pendingMedia.clear(ctx.senderPhone);
    return {
      handled: true,
      replyText: cleared
        ? '🗑️ Borré el video/imagen que tenías en espera de audio.'
        : 'No tenías ningún sticker en espera de audio.',
    };
  }

  if (commandToken === '!pack') {
    if (!argsText) {
      return {
        handled: true,
        replyText: 'Uso: `!pack Nombre del Pack | Tu Nombre`\nEjemplo: `!pack Memes VIP | Nazak`',
      };
    }
    const [packNameRaw, authorRaw] = argsText.split('|').map((s) => s.trim());
    const packName = packNameRaw || ctx.config.stickerPackName;
    const author = authorRaw || ctx.config.stickerAuthor;
    await ctx.allowlist.setPackPreference(ctx.senderPhone, { packName, author });
    return {
      handled: true,
      replyText: `✅ Guardado para tus próximos stickers:\n• Pack: *${packName}*\n• Autor: *${author}*`,
    };
  }

  // Unified !admin command (restricted exclusively to main admin number)
  if (commandToken === '!admin') {
    if (!ctx.isAdmin) {
      return { handled: true, replyText: '⛔ Este comando es exclusivo del administrador principal.' };
    }
    if (!argsText) {
      return { handled: true, replyText: buildAdminHelpMessage() };
    }

    const subToken = argsText.split(/\s+/)[0]?.toLowerCase() ?? '';
    const subArgs = argsText.slice(subToken.length).trim();

    if (subToken === 'ayuda' || subToken === 'help' || subToken === 'menu') {
      return { handled: true, replyText: buildAdminHelpMessage() };
    }
    if (subToken === 'agregar' || subToken === 'add' || subToken === 'permitir' || subToken === 'dar' || subToken === '+') {
      return executeAllowAdd(ctx, subArgs, '!admin agregar');
    }
    if (subToken === 'quitar' || subToken === 'eliminar' || subToken === 'remove' || subToken === 'del' || subToken === '-') {
      return executeAllowRemove(ctx, subArgs, '!admin quitar');
    }
    if (subToken === 'lista' || subToken === 'list' || subToken === 'ver' || subToken === 'allowlist') {
      return executeAllowList(ctx);
    }
    if (subToken === 'estado' || subToken === 'status' || subToken === 'info') {
      const activeBotPhone = ctx.botPhoneNumber || ctx.config.botPhoneNumber;
      return {
        handled: true,
        replyText: [
          '*🛡️ Estado Admin*',
          `• Bot: ${activeBotPhone ? formatPhoneDisplay(activeBotPhone) : 'Modo QR'}`,
          `• Admin: ${formatPhoneDisplay(ctx.allowlist.getAdminPhone())}`,
          `• Usuarios permitidos: ${ctx.allowlist.listUsers().length}`,
          `• Límite WebP por defecto: ${Math.round(ctx.config.maxWebpBytes / 1024)} KB (con \`max\`: 995 KB / 10s)`,
        ].join('\n'),
      };
    }

    // Convenience: "!admin +573001234567 Nombre" adds directly without typing "agregar"
    if (/^[+\d]/.test(subToken)) {
      return executeAllowAdd(ctx, argsText, '!admin agregar');
    }

    return { handled: true, replyText: buildAdminHelpMessage() };
  }

  // Direct admin shortcut commands
  if (commandToken === '!permitir' || commandToken === '!add' || commandToken === '!agregar') {
    return executeAllowAdd(ctx, argsText, '!permitir');
  }

  if (commandToken === '!quitar' || commandToken === '!remove' || commandToken === '!eliminar') {
    return executeAllowRemove(ctx, argsText, '!quitar');
  }

  if (commandToken === '!lista' || commandToken === '!list' || commandToken === '!allowlist') {
    return executeAllowList(ctx);
  }

  return { handled: false };
}
