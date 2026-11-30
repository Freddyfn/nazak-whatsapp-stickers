<div align="right">
  <a href="README.md">English</a> | <strong>Español</strong>
</div>

# Nazak

**Bot self-hosted de stickers para WhatsApp + panel de control web.** Convierte videos, imágenes y stickers existentes en **Sound Stickers** de WhatsApp (`WebP` `512x512` + pista de audio `OGG/Opus` sincronizada) o stickers normales directamente desde el chat, usando tu propio número secundario.

![Node.js](https://img.shields.io/badge/node-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white)
![Licencia: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)
![Docker Multi-Arch](https://img.shields.io/badge/docker-amd64%20%7C%20arm64-2496ED?style=flat-square&logo=docker&logoColor=white)

> **¿En qué se diferencia?**
> Muchos bots quitan el audio, bajan demasiado los FPS al comprimir o dejan paneles expuestos. Nazak procesa video y audio sincronizados con FFmpeg preservando las banderas `VP8X` del WebP, incluye un panel web privado (`127.0.0.1`), lista blanca administrada desde WhatsApp (`!admin`) y asistente inicial `npm run setup`.

---

## Funciones principales

- **Sound Stickers (`WebP + Opus`)**: Manda un video para recibir el sticker animado con su audio automático, o combina cualquier imagen, video o sticker con una nota de voz o MP3.
- **Cancelación automática en 1 minuto**: Si envías primero un sticker esperando audio y no mandas audio en 60 segundos, el borrador se cancela solo.
- **Calidad adaptativa y modo `max`**: Por defecto mantiene clips fluidos de hasta `5s` / `850 KB`; escribe `max` (o `!max`) en la descripción para subir al tope de WhatsApp (`10s` / `~995 KB`).
- **Opciones en la descripción (ES/EN)**: Recorte (`arriba`, `abajo`, `izq`, `der`), `blur`, `fit`, `zoom`, recorte de tiempo (`0:02 5s`, `3-8`), velocidad, volumen, espejo, texto meme, FPS y `!pack` personal.
- **Lista blanca y comando `!admin`**: Solo los números autorizados pueden usar el bot. Administra accesos desde tu WhatsApp personal con `!admin` (incluso reenviando tarjetas de contacto) o desde el panel web local.
- **Seguridad primero**: El panel web solo acepta tráfico local (`127.0.0.1` / `localhost` con validación de origen); el despliegue en Azure corre sin puertos públicos (`ingress: null`).

---

## Elige tu modo de instalación

Solo necesitas un número secundario para el bot y tu número personal como administrador.

| Modo | Ideal para | Costo | Persistencia | Tiempo |
| :--- | :--- | :--- | :--- | :--- |
| **[Windows 1-Clic](#1-windows-1-clic-sin-usar-consola)** | Probar rápido en tu PC Windows | Gratis | Carpeta local | ~2 min |
| **[CLI Local (`Node.js`)](#2-cli-local-windows--macos--linux)** | Uso/desarrollo en Windows, macOS o Linux | Gratis | Carpeta local | ~2 min |
| **[Docker Compose (Local / VPS Gratis 24/7)](#3-docker-compose-local-o-vps-gratuito-247)** | Correr 24/7 en Oracle Cloud Free / Linux | \$0 (VM gratuita) | Volumen local | ~5 min |
| **[Azure Container Apps](#4-azure-container-apps-aislado)** | Créditos cloud / Azure for Students sin puertos públicos | Créditos Azure | Azure Files | ~8 min |

---

## Inicio rápido (el camino más corto)

```bash
git clone https://github.com/Freddyfn/nazak-whatsapp-stickers.git
cd nazak-whatsapp-stickers
npm install
npm run setup
npm run panel:open
```

Escanea el QR en `http://127.0.0.1:3847` (o usa código de 8 dígitos si lo elegiste en el setup), pulsa **Iniciar Bot** y envía un video o `!ayuda` al chat del bot.

---

## Guías detalladas por modo

### 1. Windows 1-Clic (sin usar consola)

Requisito previo: [Node.js 20+](https://nodejs.org/) (en Windows los binarios de FFmpeg/FFprobe se descargan automáticamente con `npm install`).

<details>
<summary>Ver pasos para Windows</summary>

1. Descarga o clona la carpeta del proyecto.
2. Haz doble clic en **`iniciar-panel.bat`** (la primera vez abre automáticamente el asistente `npm run setup` para crear tu `.env` y luego abre `http://127.0.0.1:3847`).
3. Presiona **Iniciar Bot** y vincula WhatsApp con el código QR o de 8 dígitos en pantalla.
4. *(Opcional)* Usa **`iniciar-bot.bat`** para consola directa o **`probar-bot.bat`** para correr verificación y pruebas.

</details>

### 2. CLI Local (Windows / macOS / Linux)

Requisito previo: **Node.js 20+**.

<details>
<summary>Ver comandos por terminal</summary>

```bash
git clone https://github.com/Freddyfn/nazak-whatsapp-stickers.git
cd nazak-whatsapp-stickers
npm install
npm run setup      # Asistente interactivo que crea .env
```

Arranca con panel gráfico o directo en terminal:

```bash
npm run panel:open # Abre el panel local en 127.0.0.1:3847
# o
npm start          # Imprime QR o código de vinculación en consola
```

Para compilar y correr en JavaScript puro (`dist/`):

```bash
npm run build
npm run start:prod
```

</details>

### 3. Docker Compose (Local o VPS gratuito 24/7)

> **¿Por qué no funciona en Vercel, Render Free o Netlify?**
> Un bot de WhatsApp mantiene un WebSocket persistente y escribe llaves Signal rotativas (`auth_info/`) todo el tiempo. Los servicios gratuitos que suspenden procesos sin tráfico HTTP o borran el disco en cada redeploy desloguean el bot.
>
> Para tenerlo **gratis 24/7 de verdad**, usa Docker Compose en una VM Linux gratuita como **Oracle Cloud Always Free** (ARM Ampere o AMD Micro) o **Google Cloud `e2-micro` Free Tier**.

<details>
<summary>Ver guía Docker y Oracle Cloud Always Free (24/7)</summary>

#### A. Levantar en local o cualquier VPS con Docker

```bash
git clone https://github.com/Freddyfn/nazak-whatsapp-stickers.git
cd nazak-whatsapp-stickers
cp .env.example .env
# Edita .env con tu ADMIN_PHONE_NUMBER (o ejecuta npm run setup si tienes Node)
mkdir -p auth_info data
docker compose up -d
docker compose logs -f
```

Escanea el QR (o copia el código de 8 dígitos) directamente desde `docker compose logs -f`. Pulsa `Ctrl+C` cuando conecte; el contenedor seguirá corriendo en segundo plano.

#### B. Usar la imagen precompilada (`ghcr.io`, ideal en VPS con poca RAM)

Al publicar un Release con tag (`v1.0.0`), GitHub Actions genera automáticamente la imagen multi-arquitectura (`linux/amd64` y `linux/arm64`) en `ghcr.io/freddyfn/nazak-whatsapp-stickers:latest`. En tu `docker-compose.yml`, cambia `build: .` por:

```yaml
image: ghcr.io/freddyfn/nazak-whatsapp-stickers:latest
```

Y ejecuta `docker compose pull && docker compose up -d`.

#### C. Consejo para VMs gratuitas de 1 GB de RAM

FFmpeg puede tener picos breves de memoria al procesar videos largos. En máquinas de 1 GB activa 1 GB de *swap*:

```bash
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
```

</details>

### 4. Azure Container Apps (aislado)

Ideal si tienes cuenta estudiantil (**Azure for Students**) o créditos en Azure y quieres aislamiento total: contenedor privado sin *ingress* ni puertos públicos (`ingress: null`), Managed Identity (`AcrPull`) sin contraseñas de ACR y almacenamiento cifrado TLS 1.2 en Azure Files.

<details>
<summary>Ver pasos de despliegue y contingencia en Azure</summary>

1. Configura tu `.env` con `npm run setup` (opcionalmente define `AZURE_RESOURCE_GROUP` / `AZURE_LOCATION`; los nombres únicos de Storage/ACR se generan de forma determinista por suscripción si no los especificas).
2. Inicia sesión en Azure CLI (`az login`) y detén cualquier instancia local del bot para no duplicar la sesión.
3. Despliega (agrega `-UploadLocalSession` si ya vinculaste WhatsApp localmente en `auth_info/`):

```powershell
.\deploy\azure-deploy.ps1 -UploadLocalSession
```

4. Controlar encendido y logs:

```powershell
.\deploy\azure-power.ps1 -Action status
.\deploy\azure-power.ps1 -Action logs
.\deploy\azure-power.ps1 -Action off   # Apaga la réplica (0)
.\deploy\azure-power.ps1 -Action on    # Enciende la réplica (1)
```

5. Si WhatsApp alguna vez cierra la sesión en la nube (`loggedOut`):

```powershell
# Opción A: re-vincula en tu PC con el panel, cierra el bot local y sube la sesión
.\deploy\azure-relink.ps1 -Mode upload

# Opción B: borra auth_info en Azure Files y saca un nuevo QR/código en los logs
.\deploy\azure-relink.ps1 -Mode remote
```

</details>

---

## Uso en WhatsApp

### Flujos rápidos
- **Video → Sound Sticker:** Manda un video y el bot devuelve el sticker animado con su audio (`5s`, `850 KB` por defecto).
- **Video/Imagen + otro audio:** Envía una imagen o video con `!audio` y después manda la nota de voz o MP3.
- **Sticker existente + audio:** Reenvía cualquier sticker al bot y manda la nota de voz dentro de **1 minuto** (si pasa el minuto sin audio, se cancela automáticamente).
- **Responder directo:** Responde a cualquier video, foto o sticker previo con una nota de voz/MP3.

### Opciones en la descripción (*caption*)

Funcionan indistintamente palabras clave en **español** o **inglés**:

| Opción / Ejemplo | Efecto |
| :--- | :--- |
| `1:1` / `crop` *(defecto)* | Recorte cuadrado centrado (`arriba`, `abajo`, `izq`, `der` mueven el enfoque) |
| `blur` / `fit` | Video/imagen completa: fondo difuminado (`blur`) o marco limpio (`fit`) |
| `zoom 1.5` / `x1.5` | Acercamiento antes del recorte (`1.0` a `4.0`) |
| `0:02 5s` / `3-8` | Segundo inicial y duración (`0.5s` a `10s`) |
| `max` / `!max` | Sube al límite máximo de WhatsApp (`10s`, tope `~995 KB`) |
| `sin audio` / `mute` | Sticker animado silencioso |
| `!audio` | Prepara la imagen/video y espera una nota de voz aparte |
| `vol 1.8` / `boost` | Ajusta el volumen (`0.1` a `4.0`, `boost` = `2.0x`) |
| `rapido` / `lento` / `vel 1.3` | Cambia velocidad de video y audio (`0.5x` a `2.0x`) |
| `espejo` / `mirror` | Voltea horizontalmente |
| `fps 12` | Ajusta FPS manualmente (`4` a `24`) |
| `arriba: "hola"` `abajo: "xd"` | Agrega texto estilo meme |
| `pack: "Memes \| Autor"` | Cambia nombre de pack/autor solo para ese sticker (`emoji:🔥` cambia el emoji) |

### Comandos

| Comando | Quién | Acción |
| :--- | :--- | :--- |
| `!ayuda` / `!help` | Autorizados | Muestra opciones y comandos |
| `!estado` / `!status` | Autorizados | Ver rol, pack activo y conteo de permitidos |
| `!pack Nombre \| Autor` | Autorizados | Guarda tu nombre de pack/autor por defecto |
| `!cancelar` / `!cancel` | Autorizados | Cancela un borrador que esté esperando audio |
| `!admin` | **Solo Admin** | Menú admin (`agregar`, `quitar`, `lista`, `estado`) |
| `!admin +573001234567 Nombre` | **Solo Admin** | Autoriza un número (también compartiendo o citando una tarjeta de contacto) |
| `!admin quitar +573001234567` | **Solo Admin** | Quita acceso a un número |

---

## Variables de entorno (`.env`)

| Variable | Defecto | Descripción |
| :--- | :--- | :--- |
| `AUTH_METHOD` | `qr` | `qr` (escanear QR) o `pairing` (código numérico de 8 dígitos) |
| `ADMIN_PHONE_NUMBER` | **Obligatoria** | Tu número personal administrador (código país + dígitos, sin `+`) |
| `BOT_PHONE_NUMBER` | Si `AUTH_METHOD=pairing` | Número secundario de WhatsApp asignado al bot |
| `STICKER_PACK_NAME` | `Nazak Stickers` | Nombre por defecto del pack EXIF |
| `STICKER_AUTHOR` | `Nazak` | Autor por defecto del pack EXIF |
| `MAX_WEBP_KB` | `850` | Límite WebP por defecto antes de usar `max` (`995 KB`) |
| `ALLOW_GROUPS` | `false` | `true` para responder también en grupos de WhatsApp |
| `PANEL_PORT` | `3847` | Puerto local del panel web (solo `127.0.0.1`) |
| `ALERT_WEBHOOK_URL` | Vacío | Webhook opcional (Discord/Slack/ntfy) si se cierra la sesión |

---

## Arquitectura y desarrollo

```text
WhatsApp (Baileys WebSocket + Signal Keys)
   ├── src/whatsapp/bot.ts          # Conexión, QR/pairing, allowlist, expiración 60s
   ├── src/whatsapp/commands.ts     # !ayuda, !pack y administración !admin
   ├── src/whatsapp/soundStickerProto.ts  # Patch Protobuf para Audio Stickers (campo 134)
   ├── src/media/optionsParser.ts   # Parser natural de opciones ES/EN
   ├── src/media/ffmpegPipeline.ts  # Codificación unificada WebP + Opus e inyección EXIF
   ├── src/panel/                   # Panel local SSE y gestión de allowlist
   └── src/setup.ts                 # Asistente interactivo .env
```

Comandos de verificación:

```bash
npm run typecheck
npm run build
npm test
```

Consulta [CONTRIBUTING.md](CONTRIBUTING.md) para colaborar con mejoras o nuevas funciones de stickers.

---

## Aviso responsable y licencia

- **Usa un número secundario.** Automatizar clientes no oficiales de WhatsApp Web conlleva riesgo de restricciones si se abusa o se hace spam. Mantén la lista blanca controlada.
- Los binarios externos de `ffmpeg` usados en ejecución están sujetos a sus respectivas licencias (GPL/LGPL).
- Proyecto publicado bajo [Licencia MIT](LICENSE).
