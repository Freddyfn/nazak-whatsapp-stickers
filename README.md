<div align="right">
  <strong>English</strong> | <a href="README.es.md">Español</a>
</div>

# Nazak

**Self-hosted WhatsApp sticker bot and web control panel.** Turn videos, images, and existing stickers into **WhatsApp Sound Stickers** (`512x512` WebP + synchronized `OGG/Opus` audio track) or standard animated/static stickers directly from chat, using your own secondary WhatsApp number.

![Node.js](https://img.shields.io/badge/node-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)
![Docker Multi-Arch](https://img.shields.io/badge/docker-amd64%20%7C%20arm64-2496ED?style=flat-square&logo=docker&logoColor=white)

> **Why another WhatsApp sticker bot?**
> Standard sticker bots strip audio, drop frames until animations look choppy, or expose public web panels. Nazak renders animated WebP + Opus audio in a synchronized FFmpeg pipeline (`VP8X` flags preserved), includes a `localhost`-only admin dashboard, and starts with an interactive `npm run setup` wizard.

---

## Core Features

- **Sound Stickers (`WebP + Opus`)**: Send a video to get a synchronized animated Sound Sticker automatically, or reply/pair any image, video, or existing sticker with a voice note or MP3.
- **1-Minute Pending Timeout**: Send an existing sticker first, then send an audio note; if no audio arrives within 60 seconds, the draft cancels automatically.
- **High-FPS Adaptive Quality**: Default target keeps clips crisp under 5s / `850 KB`; add `max` (or `!max`) in the caption to unlock WhatsApp's higher ceiling (~10s / `995 KB`).
- **Natural Caption Editing (EN/ES)**: Crop anchors, `blur`, `fit`, `zoom`, trimming (`0:02 5s`, `3-8`), speed, volume boost, flip, meme text, FPS limit, and per-user `!pack`.
- **Allowlist + `!admin` in WhatsApp**: Only numbers you approve can trigger the bot. Manage access straight from your personal WhatsApp via `!admin` (including sharing contact cards) or from the local web panel.
- **Safe by Default**: Local panel binds strictly to `127.0.0.1` with origin checks; cloud deployment runs without public inbound ports (`ingress: null`).

---

## Choose Your Installation Mode

Pick the workflow that fits your setup. You only need a secondary WhatsApp number for the bot and your main phone number as admin.

| Mode | Best for | Cost | Persistence | Setup time |
| :--- | :--- | :--- | :--- | :--- |
| **[Windows 1-Click](#1-windows-1-click-no-terminal-needed)** | Testing quickly on Windows PC | Free | Local folder | ~2 min |
| **[Local CLI (`Node.js`)](#2-local-cli-windows--macos--linux)** | Developers on Windows, macOS, or Linux | Free | Local folder | ~2 min |
| **[Docker Compose (Local / Free 24/7 VPS)](#3-docker-compose-local-or-free-247-vps)** | Always-on bot on Oracle Cloud / Linux | \$0 (Free tier VM) | Docker volume | ~5 min |
| **[Azure Container Apps](#4-azure-container-apps-isolated)** | Student/cloud credits without public ports | Azure credits | Azure Files | ~8 min |

---

## Quick Start (Fastest Path)

```bash
git clone https://github.com/Freddyfn/nazak-whatsapp-stickers.git
cd nazak-whatsapp-stickers
npm install
npm run setup
npm run panel:open
```

Scan the QR code shown at `http://127.0.0.1:3847` (or use an 8-digit pairing code if selected during setup), click **Start Bot**, and send a video or `!help` to your bot number.

---

## Detailed Setup Guides

### 1. Windows 1-Click (No Terminal Needed)

Prerequisites: [Node.js 20+](https://nodejs.org/) (FFmpeg/FFprobe binaries are bundled automatically via npm for local runs).

<details>
<summary>Show Windows launcher steps</summary>

1. Download or clone the repository folder.
2. Double-click **`iniciar-panel.bat`** (opens the setup wizard on first launch, creates `.env`, and opens `http://127.0.0.1:3847`).
3. Click **Iniciar Bot** and link WhatsApp with the QR code or 8-digit code shown on screen.
4. *(Optional)* Use **`iniciar-bot.bat`** to run console-only, or **`probar-bot.bat`** to run typechecks and unit tests.

</details>

### 2. Local CLI (Windows / macOS / Linux)

Prerequisites: **Node.js 20+**.

<details>
<summary>Show CLI setup commands</summary>

```bash
git clone https://github.com/Freddyfn/nazak-whatsapp-stickers.git
cd nazak-whatsapp-stickers
npm install
npm run setup      # Generates .env interactively
```

Start with the web panel or headless terminal:

```bash
npm run panel:open # Starts localhost:3847 control panel
# or
npm start          # Prints QR or 8-digit pairing code directly in terminal
```

For production builds without `tsx`:

```bash
npm run build
npm run start:prod
```

</details>

### 3. Docker Compose (Local or Free 24/7 VPS)

> **Why doesn't this run on Vercel, Render Free, or Netlify?**
> WhatsApp bots maintain a stateful WebSocket session and write rotated Signal encryption keys (`auth_info/`) continuously. Serverless functions and free web services that sleep on idle or wipe ephemeral disks will log your bot out.
>
> For true **free 24/7 hosting**, run Docker Compose on a free Linux VM such as **Oracle Cloud Always Free** (ARM Ampere or AMD Micro) or **Google Cloud `e2-micro` Free Tier**.

<details>
<summary>Show Docker & Oracle Cloud Always Free (24/7) guide</summary>

#### A. Run locally or on any VPS with Docker

```bash
git clone https://github.com/Freddyfn/nazak-whatsapp-stickers.git
cd nazak-whatsapp-stickers
cp .env.example .env
# Edit .env with your ADMIN_PHONE_NUMBER (or run npm run setup if Node is installed)
mkdir -p auth_info data
docker compose up -d
docker compose logs -f
```

Scan the QR code (or read the 8-digit pairing code) directly from `docker compose logs -f`. Press `Ctrl+C` once connected—the container keeps running in the background.

#### B. Using the prebuilt multi-arch image (`ghcr.io`, saves RAM on free VMs)

Once a release tag is published via GitHub Actions, `ghcr.io/freddyfn/nazak-whatsapp-stickers:latest` supports both `linux/amd64` and `linux/arm64`. Replace `build: .` in `docker-compose.yml` with:

```yaml
image: ghcr.io/freddyfn/nazak-whatsapp-stickers:latest
```

Then run `docker compose pull && docker compose up -d`.

#### C. Tips for 1 GB RAM Free VMs (e.g. Google `e2-micro` or Oracle AMD Micro)

FFmpeg video encoding briefly uses extra memory. On 1 GB RAM instances, enable a 1 GB swapfile before launching:

```bash
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
```

</details>

### 4. Azure Container Apps (Isolated)

Best if you have **Azure for Students** or Azure credits and want an isolated container with zero public inbound ports (`ingress: null`), Managed Identity image pulls, and TLS 1.2 Azure Files persistence.

<details>
<summary>Show Azure deployment and relink steps</summary>

1. Configure `.env` with `npm run setup` (optionally set `AZURE_RESOURCE_GROUP` / `AZURE_LOCATION` overrides; globally unique Storage/ACR names are derived automatically per subscription).
2. Log in with Azure CLI (`az login`) and stop any running local bot instance so the WhatsApp session is not duplicated.
3. Deploy (include `-UploadLocalSession` if you already linked WhatsApp locally in `auth_info/`):

```powershell
.\deploy\azure-deploy.ps1 -UploadLocalSession
```

4. Manage power and logs:

```powershell
.\deploy\azure-power.ps1 -Action status
.\deploy\azure-power.ps1 -Action logs
.\deploy\azure-power.ps1 -Action off   # Scale to 0 replicas
.\deploy\azure-power.ps1 -Action on    # Scale back to 1 replica
```

5. If WhatsApp ever logs out the cloud session (`loggedOut`), relink cleanly:

```powershell
# Option A: Link on your PC via panel/CLI, stop local bot, upload session
.\deploy\azure-relink.ps1 -Mode upload

# Option B: Clear cloud auth_info and grab a fresh QR/code from Azure logs
.\deploy\azure-relink.ps1 -Mode remote
```

</details>

---

## Using Nazak on WhatsApp

### Quick Workflows
- **Video → Sound Sticker:** Send any video/GIF and get back an animated sticker with synchronized audio (default `5s`, `850 KB`).
- **Video/Image + Custom Audio:** Send an image with `!audio` (or send a video with `!audio`), then reply/send a voice note or MP3.
- **Existing Sticker + Audio:** Send any sticker from your collection, then send an audio message within **60 seconds**.
- **Reply Directly:** Reply to any existing video, image, or sticker with a voice note/MP3.

### Caption Customization Flags

Both **English** and **Spanish** keywords work interchangeably in any caption:

| Flag / Example | Effect |
| :--- | :--- |
| `crop` / `1:1` *(default)* | Square center crop (`top`, `bottom`, `left`, `right` shift anchor) |
| `blur` / `fit` | Keep full frame with blurred background (`blur`) or solid/transparent pad (`fit`) |
| `zoom 1.5` / `x1.5` | Zoom before cropping (`1.0` to `4.0`) |
| `0:02 5s` / `3-8` | Trim start timestamp and duration (`0.5s` to `10s`) |
| `max` / `!max` | Unlock WhatsApp's upper limit (`10s` max, `~995 KB` WebP ceiling) |
| `mute` / `sin audio` | Output a silent sticker |
| `!audio` | Prepare media and wait up to 60s for a separate audio track |
| `vol 1.8` / `boost` | Adjust volume (`0.1` to `4.0`, `boost` = `2.0x`) |
| `fast` / `slow` / `speed 1.3` | Change playback speed (`0.5x` to `2.0x`; `rapido`/`lento` also work) |
| `mirror` / `flip` / `espejo` | Flip horizontally |
| `fps 12` | Override target FPS (`4` to `24`) |
| `top: "hi"` `bottom: "bye"` | Add meme-style captions (`arriba:` / `abajo:` / `text:`) |
| `pack: "Memes \| Author"` | One-off pack name and author (`emoji:🔥` sets reaction tag) |

### Bot & Admin Commands

| Command | Who | Action |
| :--- | :--- | :--- |
| `!help` / `!ayuda` | Allowed users | Show sticker options and command summary |
| `!status` / `!estado` | Allowed users | Check role, current pack preference, and allowlist count |
| `!pack Name \| Author` | Allowed users | Save personal default sticker pack metadata |
| `!cancel` / `!cancelar` | Allowed users | Discard a pending `!audio` / sticker draft |
| `!admin` | **Admin only** | Open admin menu (`!admin add`, `remove`, `list`, `status`) |
| `!admin +573001234567 Name` | **Admin only** | Authorize a phone number (or attach/reply to a contact card) |
| `!admin remove +573001234567` | **Admin only** | Revoke access for a phone number |

---

## Environment Configuration (`.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `AUTH_METHOD` | `qr` | `qr` (scan QR) or `pairing` (8-digit phone link code) |
| `ADMIN_PHONE_NUMBER` | **Required** | Your main personal WhatsApp number (`digits` with country code, no `+`) |
| `BOT_PHONE_NUMBER` | Required if `pairing` | Secondary WhatsApp number used by the bot |
| `STICKER_PACK_NAME` | `Nazak Stickers` | Default EXIF sticker pack name |
| `STICKER_AUTHOR` | `Nazak` | Default EXIF sticker publisher/author |
| `MAX_WEBP_KB` | `850` | Default WebP ceiling before `max` flag (`995 KB`) |
| `ALLOW_GROUPS` | `false` | Set `true` to process messages inside WhatsApp groups |
| `PANEL_PORT` | `3847` | Local web control panel port (`127.0.0.1` only) |
| `ALERT_WEBHOOK_URL` | Empty | Optional Discord/Slack/ntfy webhook for logout notifications |

---

## Architecture & Development

```text
WhatsApp (Baileys WebSocket + Signal Keys)
   ├── src/whatsapp/bot.ts          # Connection, QR/pairing, allowlist gate, 60s pending TTL
   ├── src/whatsapp/commands.ts     # !help, !pack, !admin allowlist controls
   ├── src/whatsapp/soundStickerProto.ts  # Protobuf wrapper for Audio Stickers (field 134)
   ├── src/media/optionsParser.ts   # Natural EN/ES caption flag parser
   ├── src/media/ffmpegPipeline.ts  # Single-pass synced WebP + Opus encoder & EXIF injector
   ├── src/panel/                   # Localhost-only SSE dashboard & allowlist manager
   └── src/setup.ts                 # Interactive .env setup CLI
```

Run checks locally:

```bash
npm run typecheck
npm run build
npm test
```

See [CONTRIBUTING.md](CONTRIBUTING.md) if you want to submit PRs or propose new sticker tools.

---

## Disclaimer & License

- **Use a secondary WhatsApp number.** Automating WhatsApp via unofficial Web clients can trigger rate limits or account restrictions if abused. Keep `allowlist` tight and avoid bulk messaging.
- Third-party tools (`ffmpeg` binaries installed separately at runtime/build time) carry their own licenses (GPL/LGPL).
- Released under the [MIT License](LICENSE).
