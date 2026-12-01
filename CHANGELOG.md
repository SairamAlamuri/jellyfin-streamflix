# Changelog

All notable changes to **StreamFlix for Jellyfin** are documented in this file and on the [GitHub Releases](https://github.com/streamflix-dev/jellyfin-streamflix/releases) page.

---

## `1.0-dev` Pre-Release Channel (`dev`)

### `v1.0.6-rc.8` (`1.0.0.10`) — Security Hardening, Stability Bug Fixes & Repository Polish
- **Security Hardening (`1.0` Feature Freeze):**
  - Replaced global `.Clear()` overflow resets in `ClientApiRateMap`, `SeerrRequestRateMap`, `ProfileSeerrQuotaLog`, and `ActiveGuestTokens` with expired-window pruning and oldest-bucket eviction so high-cardinality traffic can never flush active rate-limit or quota buckets, and added `Retry-After` response headers on `429` responses.
  - Enforced **continuous server-side Kids Bedtime validation** (`403 SF-PROF-308`) on active `/StreamFlix/Api/v1/*` endpoints so tokens minted prior to bedtime are blocked immediately once a Kids Bedtime window begins.
  - Enforced strict Guest Pass session-to-device token prefix binding (`streamflix-guest-{passId}-*`) in `GetCallerAsync`.
  - Redacted internal `serverId`, `serverName`, and `pluginVersion` from unauthenticated `GET /StreamFlix/Api/v1/Auth/Config` responses (keeping full server metadata strictly on authenticated `/Api/v1/Capabilities`).
  - Added controller-wide `[RequestSizeLimit(65_536)]` bounds (with explicit overrides on avatar upload, admin config save, and backup import) plus `Cross-Origin-Resource-Policy: same-origin` and `Permissions-Policy` response headers.
  - Added automated **GitHub CodeQL** (`C#` + `JavaScript`) static security scanning and **Dependabot** dependency monitoring.
- **Setup Wizard & Settings Dashboard Controls:**
  - Added a direct **Custom Client & Third-Party App API (`/StreamFlix/Api/v1`)** enable/disable toggle in **Step 4** of the 60-second Guided Setup Wizard and mirrored it inside **Dashboard → StreamFlix → Sign-In & SSO** alongside **Features & Requests**.
- **Bug Fixes & Runtime Stability:**
  - Fixed a video player OSD bug where a transient `/Sessions` network error left `osdState.infoFor` latched, preventing episode title, Skip Intro segment, and Next Episode metadata retries during playback.
  - Added bounded capacity pruning (`PruneBoundedSeerrCache`) to `ApiAuthCache` and `PublicSettingsCache` in `StreamFlixSeerrService` to eliminate unbounded static dictionary growth over long server uptimes.
  - Fixed `StreamFlixStartupFilter` to handle `HEAD /web/index.html` identically to `GET` (consistent `ETag` and `Content-Length` headers for reverse proxies) and guarded header writes with `!Response.HasStarted`.
  - Standardized `Math.Max(1, ...)` and `Retry-After` headers across all login and recovery `429` lockout paths.
  - Preserved all `1.0` server settings, Custom Client API scopes, custom photo avatar flags, and per-profile Auto-Skip modes during tolerant XML shadow-backup recovery.
- **Repository Polish:**
  - Migrated `manifest.json` package URLs on `dev` to official **GitHub Releases** assets and removed legacy binary `.zip` clutter from the Git source tree.

### `v1.0.6-rc.7` (`1.0.0.9`) — Official StreamFlix `1.0` Feature Freeze
- Marked official **Feature Freeze** for StreamFlix `1.0`.
- Shipped the versioned **Custom Client REST API (`/StreamFlix/Api/v1/*`)** (24 endpoints across 6 independent scopes with strict opt-in CORS defense), **Hover Video Previews**, **`Ctrl+K` Universal Command Palette**, **Franchise Collection Timelines**, **Custom Photo Avatars**, **Cinema Player Speed/Sleep/PiP & Chapters**, **Reverse Proxy & `fail2ban` Config Generator**, and the **Official GitHub Wiki**.
- Fixed `Standard | Large` UI Size switching, multi-season Seerr Request modal action footer visibility, and Hero billboard progress bar animation & post-playback sync.

---

## Stable Channel (`main`)

### `v0.9.10.4` (`0.9.10.4`) — Latest `0.9.x` Stable Release
- Multi-ABI Jellyfin support (`10.9.x`, `10.10.x`, `10.11.x`, and `12.x`), Household SSO (`Google OAuth 2.0`, `Custom OIDC PKCE`, `Scan with Phone` QR pairing, Jellyfin login, LAN/Tailscale bypass), real Jellyfin user profiles, synced Watch Together rooms, Temporary QR Guest Passes, Skip Intro & Credits (`MediaSegments` + `Intro Skipper`), and keyless Seerr media requests.
