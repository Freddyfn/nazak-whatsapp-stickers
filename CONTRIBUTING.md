# Contributing to Nazak

Thanks for helping improve **Nazak**! Whether it's better FFmpeg presets, new sticker tools, or clearer docs, contributions are welcome.

## Local Development Setup

```bash
git clone https://github.com/Freddyfn/nazak-whatsapp-stickers.git
cd nazak-whatsapp-stickers
npm install
npm run setup
```

Start the bot in watch mode or via the local control panel:

```bash
npm run dev
# or
npm run panel:open
```

## Before Opening a Pull Request

Run type-checking, compilation, and the full test suite:

```bash
npm run typecheck
npm run build
npm test
```

## Guidelines

- Keep FFmpeg/media logic tested in `tests/ffmpegPipeline.test.ts` or dedicated unit tests.
- Never commit `.env`, `auth_info/`, `data/`, or real phone numbers.
- Keep pull requests focused on one clear change.
