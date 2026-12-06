# Muyu homepage replacement (review copy)

This Vue/Vite app adapts DrTonks/tonks-home and is intended to build to the site root `/`. For the current static site this build output is copied into the repository root (or configured as the document root). The upstream SFTP deploy script is not to be run.

The profile uses Muyu public links and the parent site's `static/img/avatar.png` and `static/img/background.jpg`. Upstream API-driven widgets still need a compatible backend/proxy; without that, status/calendar/music/community data may be empty or unavailable.

Run `pnpm dev` here for review. Build output is `dist/`; it is not published automatically.
