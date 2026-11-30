# Changelog

All notable changes to this project will be documented in this file.

## [1.0.0] - 2026-11-30

### Added
- Animated and static WhatsApp **Sound Stickers** (`512x512` WebP + synchronized `OGG/Opus` audio track via custom Protobuf payload).
- Smart multi-pass FFmpeg pipeline preserving frame smoothness (`VP8X` flags intact) and adaptive quality under WhatsApp size limits (`850 KB / 5s` default, or `max` for `995 KB / 10s`).
- Sticker-then-audio workflow with automatic 1-minute draft timeout (`PendingMediaStore`).
- Caption options for crop anchors (`top`, `bottom`, `left`, `right`), `blur`, `fit`, `zoom`, trimming (`0:02 5s`, `2-7`), speed, volume, flip, meme text, FPS control, and custom `!pack`.
- WhatsApp admin management (`!admin` with contact-card support) and localhost-only Web Control Panel (`127.0.0.1:3847`) with live SSE logs and QR / 8-digit pairing code support.
- Interactive `npm run setup` CLI wizard, multi-arch `Dockerfile` + `docker-compose.yml`, and isolated Azure Container Apps deployment scripts (`deploy/`).
