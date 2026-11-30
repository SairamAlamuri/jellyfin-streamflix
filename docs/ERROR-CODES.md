# StreamFlix Error Code Reference & Troubleshooting Guide

Every error banner, toast, and diagnostic check in **StreamFlix v1.0** includes a structured `SF-<CATEGORY>-<NNN>` error code and a **1-click `Copy Report`** button.

- **Zero Secrets by Design:** Clicking **Copy Report** generates a sanitized Markdown block (containing the error code, StreamFlix version, subpath/layout mode, HTTP status, and UTC timestamp) with **zero** tokens, passwords, API keys, or email addresses.
- **In-App Lookup:** You can also search any `SF-*` code live inside **Dashboard → Plugins → StreamFlix → Error Codes** or **User Settings → Diagnostics & Error Code Guide**.

---

## Emergency Administrator Recovery (`?sf_admin_recovery=1`)

StreamFlix injects a zero-flash dark boot cloak and a 4.5-second dead-man's watchdog (`/StreamFlix/BootGuard`).

- **Strict Admin-Only Fail-Open:** If a browser extension, strict CSP header, or misconfigured reverse proxy ever blocks `/StreamFlix/ClientScript` from initializing within 4.5 seconds — **or** if you append `?sf_admin_recovery=1` to your Jellyfin URL (e.g. `https://media.example.com/web/index.html?sf_admin_recovery=1`) — StreamFlix displays the **Administrator Recovery Sign-In** dialog (`SF-BOOT-001`).
- **Household Gate Remains Protected:** Non-administrator accounts are strictly rejected (`403 SF-ADMIN-601`), so regular viewers or anonymous visitors can never bypass the Household Sign-In Gate. Verified Jellyfin **Administrators** are authenticated server-side and routed directly to **Dashboard → Plugins → StreamFlix → System & Backup** to run the 10-Point Health Check or adjust settings.

---

## Complete `SF-*` Error Code Catalog

### Boot & Bundle Watchdog (`001–099`)

| Code | Title | What It Means | How to Fix |
| :--- | :--- | :--- | :--- |
| `SF-BOOT-001` | UI Bundle Blocked or Timed Out | `ClientScript` did not finish loading within 4.5 seconds (script blocker, strict proxy CSP, or mismatched subpath rule). | Check browser content blockers, confirm `/StreamFlix/*` routes reach Jellyfin (including any `/jellyfin` BaseUrl subpath), or sign in via `?sf_admin_recovery=1` as a Jellyfin Administrator. |

### Authentication & Household Session (`100–199`)

| Code | Title | What It Means | How to Fix |
| :--- | :--- | :--- | :--- |
| `SF-AUTH-101` | Household Sign-In Required | This device does not have an active signed StreamFlix household session yet (or the session expired or was revoked). | Sign in on the StreamFlix gate using Google, Custom OIDC, Jellyfin Login, or Scan with Phone. |
| `SF-AUTH-102` | Invalid Username or Password | Jellyfin rejected the supplied username or password. | Double-check your Jellyfin username and password, or reset the password in **Jellyfin Dashboard → Users**. |
| `SF-AUTH-103` | Sign-In Temporarily Rate-Limited | Too many failed login or pairing attempts came from this IP address within 5 minutes. | Wait for the lockout timer to expire, and verify your reverse proxy forwards `X-Forwarded-For` with Known Proxies configured in Jellyfin. |
| `SF-AUTH-104` | Google Sign-In Disabled | Google Sign-In is turned off or missing a Google OAuth Client ID. | Enable Google Sign-In and paste your `.apps.googleusercontent.com` Client ID in **Sign-In & SSO**. |
| `SF-AUTH-105` | Google Token Verification Failed | Google rejected the OAuth token or the token was issued for a different Client ID. | Ensure your exact HTTPS origin and redirect URIs are listed in **Google Cloud Console → Credentials**. |
| `SF-AUTH-106` | Google Account Not on Allowlist | Your Google email was verified, but is not in **Approved Google Accounts** or locked to a profile. | Add the Google email under **Sign-In & SSO → Approved Google Accounts**. |
| `SF-AUTH-107` | Standard Jellyfin Login Disabled | Username/password household login is currently disabled in StreamFlix settings. | Sign in with SSO/Guest Pass, or enable **Jellyfin Username & Password Login** in **Sign-In & SSO**. |
| `SF-AUTH-108` | Admin Fallback Restricted | Admin-only fallback login is disabled or restricted to local LAN / Tailscale IPs. | Connect from your home LAN/Tailscale or adjust **Admin-Only Password Fallback** in **Sign-In & SSO**. |
| `SF-AUTH-109` | Sign-In Gate or Admin Lock Warning | Either no primary sign-in method is enabled yet, or an Administrator-linked profile has no PIN or account lock. | Run the **Quick Setup Wizard** or add a PIN / Account Lock to the Owner profile in **Manage Profiles**. |
| `SF-AUTH-110` | Active Profile Session Required | The underlying Jellyfin user token expired or was signed out on the server. | Re-select your profile on *"Who's watching?"* to mint a fresh Jellyfin token. |
| `SF-AUTH-111` | Remote WAN Access Disabled | This Jellyfin user does not have *Allow remote connections to this server* enabled. | Connect from LAN or enable remote access for that user in **Jellyfin Dashboard → Users**. |
| `SF-AUTH-112` | Cross-Origin Request Blocked | A state-changing `POST`/`PUT`/`DELETE` request arrived with a cross-site `Origin` or `Sec-Fetch-Site: cross-site` header. | Open StreamFlix directly from your Jellyfin domain, and ensure your reverse proxy forwards the public `Host` (or `X-Forwarded-Host`). |

### Custom OpenID Connect / SSO (`200–299`)

| Code | Title | What It Means | How to Fix |
| :--- | :--- | :--- | :--- |
| `SF-OIDC-201` | OpenID Connect Not Configured | Custom OIDC is off or missing its Issuer URL / Client ID. | Configure OIDC Issuer URL and Client ID in **Sign-In & SSO** and click **Test OIDC Discovery**. |
| `SF-OIDC-202` | OIDC Discovery Unreachable | Jellyfin could not reach your identity provider's `.well-known/openid-configuration` or JWKS signing keys. | Verify container DNS and outbound HTTPS from the Jellyfin host to your OIDC provider (`Authentik`, `Authelia`, `Pocket ID`, `Keycloak`). |
| `SF-OIDC-203` | OIDC Sign-In State Expired | The 10-minute PKCE sign-in state expired or was opened in a different browser session. | Start the SSO sign-in flow again from the StreamFlix Sign-In screen. |
| `SF-OIDC-204` | OIDC Token Exchange Failed | The identity provider rejected the authorization code or client secret during token exchange. | Check your OIDC Client Secret and ensure the exact `/StreamFlix/Oidc/Callback` URI is registered in your IdP. |
| `SF-OIDC-205` | OIDC User Not on Allowlist | OIDC allowlist enforcement is enabled and your verified email/username/`sub` is not listed. | Add the identifier to **Approved OIDC Users** (or disable the allowlist if your IdP already restricts client assignments). |
| `SF-OIDC-206` | Desktop/Phone Relay Secret Invalid | The one-time desktop or QR sign-in relay token expired or was already claimed. | Start sign-in again or refresh the QR code. |
| `SF-OIDC-208` | Reverse Proxy HTTPS Header Missing | Traffic reached Jellyfin over plain HTTP without `X-Forwarded-Proto: https`, producing `http://` callback URLs. | Configure Nginx/Caddy/Traefik/Cloudflare to send `X-Forwarded-Proto` and `X-Forwarded-Host`, and configure Known Proxies in Jellyfin Networking. |

### Household Profiles, Locks & PINs (`300–399`)

| Code | Title | What It Means | How to Fix |
| :--- | :--- | :--- | :--- |
| `SF-PROF-300` | Profile Not Found | The selected StreamFlix profile was deleted or no longer exists. | Refresh the page and choose an active profile. |
| `SF-PROF-301` | Profile Missing Linked Jellyfin User | This profile is not linked to an existing Jellyfin Server User. | Open **Dashboard → Plugins → StreamFlix → System & Backup** and click **🔧 Repair Profile Links** (or re-link in **Manage Profiles**). |
| `SF-PROF-302` | Jellyfin Direct Session Failed | Jellyfin could not create a session for the profile's linked server user. | Verify the linked user is active in **Jellyfin Dashboard → Users**. |
| `SF-PROF-303` | Linked Jellyfin User Disabled | The Jellyfin Server User mapped to this profile is currently disabled. | Re-enable the user in **Jellyfin Dashboard → Users**. |
| `SF-PROF-304` | Profile Locked to Another Account | This profile is locked to a specific Google, OIDC, or Jellyfin account that does not match your session. | Sign out and sign back in with the account linked to that profile. |
| `SF-PROF-305` | Administrator Account Required | Only an active Jellyfin Administrator can create, delete, or re-link Administrator profiles. | Switch to your Owner / Administrator profile first. |
| `SF-PROF-306` | Profile Validation Error | A profile field (name, 4–8 digit PIN, or `HH:mm` bedtime window) failed validation. | Fix the highlighted field and save again. |
| `SF-PROF-307` | Profile Switch Not Permitted | Your current session is not permitted to activate this profile. | Sign in with the matching account or set a PIN/Account Lock on the profile. |
| `SF-PIN-310` | Profile PIN Required | This profile is protected by a 4–8 digit PIN. | Enter the profile's PIN to continue. |
| `SF-PIN-311` | Adult PIN Required to Exit Kids Mode | Kids Exit Lock is active on the current Kids profile. | Enter any adult profile's PIN to exit Kids Mode. |
| `SF-PIN-312` | Incorrect PIN | The entered PIN did not match. | Try again or have a Jellyfin Administrator reset the profile PIN in **Manage Profiles**. |
| `SF-PIN-313` | PIN Pad Temporarily Locked | Too many incorrect PIN attempts triggered brute-force protection. | Wait 5 minutes before trying again. |

### Seerr / Jellyseerr / Overseerr (`400–499`)

| Code | Title | What It Means | How to Fix |
| :--- | :--- | :--- | :--- |
| `SF-SEERR-401` | Media Requests Not Permitted | Media requests are disabled for this profile, Kids profile, or Guest Pass, or the Seerr API key was rejected. | Check Seerr permissions in **Features & Requests** and click **Test Seerr Connection**. |
| `SF-SEERR-402` | Seerr Server Unreachable | Jellyfin could not connect to the configured Seerr / Jellyseerr URL. | Ensure the Seerr URL (e.g. `http://jellyseerr:5055`) is reachable from inside the Jellyfin container/host. |
| `SF-SEERR-403` | Seerr Request Timed Out | Seerr took too long while contacting TMDB, Radarr, or Sonarr. | Retry in a moment and verify Radarr/Sonarr connectivity inside Seerr. |
| `SF-SEERR-404` | Seerr Request Rejected | Seerr returned an error for this title or season request (e.g., already requested or missing root folder). | Open Seerr directly to verify quality profiles and root folders. |
| `SF-SEERR-405` | 7-Day Request Quota Reached | This profile has used all of its allowed media requests for the rolling 7-day window. | Wait for older requests to age past 7 days or raise the profile's quota in **Manage Profiles**. |
| `SF-SEERR-406` | Too Many Requests Submitted | Burst rate limit triggered due to rapid request submissions. | Wait a minute before submitting more media requests. |

### Temporary Guest Passes (`500–599`)

| Code | Title | What It Means | How to Fix |
| :--- | :--- | :--- | :--- |
| `SF-GUEST-501` | Guest Passes Disabled | Temporary Guest Passes are turned off on this server. | Enable **Temporary Guest Passes** in **Features & Requests**. |
| `SF-GUEST-502` | Guest Pass Invalid, Revoked, or Expired | The Guest Pass link/code expired, reached its device cap, or was revoked by the host. | Ask the server host to generate a fresh Guest Pass QR or invite link. |
| `SF-GUEST-503` | Guest Pass Attempts Rate-Limited | Too many invalid Guest Pass codes were tried from this IP. | Wait 5 minutes and paste the exact invite link or code. |
| `SF-GUEST-504` | Action Restricted on Guest Pass | Temporary Guest Passes are locked to one viewer profile and cannot alter household profiles or layouts. | Sign in with a full household account to manage profiles or preferences. |
| `SF-GUEST-505` | Guest Pass Cannot Target Admin | Guest Passes can never be linked to a Jellyfin Administrator profile. | Assign the Guest Pass to a standard non-admin viewer profile. |

### Administration, Watch Together & System (`600–799`)

| Code | Title | What It Means | How to Fix |
| :--- | :--- | :--- | :--- |
| `SF-ADMIN-601` | Administrator Privileges Required | This action or page is restricted to an active Jellyfin Administrator. | Switch to your Owner / Administrator profile first. |
| `SF-ADMIN-602` | Configuration Validation Failed | One or more settings sent to `AdminConfig` were invalid or out of range. | Review highlighted fields in StreamFlix Settings and save again. |
| `SF-WP-620` | Watch Together Error | Could not create or update the Watch Together room. | Verify Watch Together is enabled and try starting the room again. |
| `SF-WP-621` | Watch Together Action Locked | Playback controls in this room are locked to the room host (or disabled for Kids). | Ask the room host to unlock guest controls. |
| `SF-WP-622` | Watch Together Room Closed | That Watch Together room code was not found or has ended. | Ask the host for an active room link or start a new room. |
| `SF-HUB-701` | Home Hub Bootstrap Failed | StreamFlix could not load initial library data from Jellyfin. | Run the **10-Point Health Check** in **System & Backup** and verify user library access. |
| `SF-REQ-740` | Malformed Request Payload | A required parameter or JSON field was missing or invalid. | Refresh the browser tab so your cached UI bundle matches the server version. |
| `SF-REQ-743` | Access Denied (`HTTP 403`) | Your current profile or session does not have permission for this resource. | Check profile library/parental restrictions or switch to an authorized profile. |
| `SF-REQ-744` | Item or Endpoint Not Found (`HTTP 404`) | The media item was removed, or a reverse proxy blocked a `/StreamFlix/*` route. | Rescan libraries if media moved, and confirm `/StreamFlix/*` routes reach Jellyfin. |
| `SF-REQ-749` | Rate Limit Reached (`HTTP 429`) | Too many requests were sent in a short window. | Wait a moment and retry. |
| `SF-SRV-750` | Server Error (`HTTP 500`) | An unexpected exception occurred on the Jellyfin server or upstream proxy. | Click **Copy Report** and check **Jellyfin Dashboard → Logs** for lines starting with `StreamFlix:`. |

### Health Check Diagnostic Codes (`SF-HC-01` – `SF-HC-10`)

- `SF-HC-01`: Web UI Bundle, Zero-Flash Boot Cloak & Brotli/Gzip Pre-Compression
- `SF-HC-02`: XML Configuration, Atomic `.tmp` Save & Shadow JSON Backup
- `SF-HC-03`: Household Sign-In Gate & Admin Profile PIN/Account Lock Safety
- `SF-HC-04`: Household Profile ↔ Jellyfin User Link Integrity
- `SF-HC-05`: Media Libraries & Compile-Time Jellyfin Adapter
- `SF-HC-06`: Origin, Subpath (`PathBase` / `X-Forwarded-Prefix`), & Reverse-Proxy HTTPS Headers
- `SF-HC-07`: Custom OIDC `.well-known` Discovery & JWKS Verification
- `SF-HC-08`: Seerr / Jellyseerr API Reachability
- `SF-HC-09`: Skip Intro & Exact-Credits Segment Providers (`MediaSegments`, `Intro Skipper`, Chapters)
- `SF-HC-10`: Cooperative Web Middleware (`File Transformation` / `WebGPU Player`)
