using System;
using System.Collections.Generic;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Jellyfin.Plugin.StreamFlix.Services;

/// <summary>
/// Canonical StreamFlix error code catalog (<c>SF-CATEGORY-NNN</c>) for consistent client diagnostics,
/// user support reports, and server health checks across Jellyfin 10.9, 10.10, 10.11, and 12.x.
/// </summary>
public static class StreamFlixErrorCodes
{
    // Boot, Injection & Bundle Watchdog (001-099)
    public const string BootBundleBlocked = "SF-BOOT-001";

    // Authentication & Household Session (100-199)
    public const string HouseholdSignInRequired = "SF-AUTH-101";
    public const string InvalidCredentials = "SF-AUTH-102";
    public const string LoginRateLimited = "SF-AUTH-103";
    public const string GoogleSignInDisabled = "SF-AUTH-104";
    public const string GoogleTokenUnverified = "SF-AUTH-105";
    public const string GoogleAccountNotApproved = "SF-AUTH-106";
    public const string StandardLoginDisabled = "SF-AUTH-107";
    public const string AdminFallbackDisabled = "SF-AUTH-108";
    public const string GateUnconfiguredOrOwnerUnprotected = "SF-AUTH-109";
    public const string JellyfinSessionRequired = "SF-AUTH-110";
    public const string RemoteAccessDisabled = "SF-AUTH-111";
    public const string CrossOriginForbidden = "SF-AUTH-112";

    // Custom OpenID Connect / SSO (200-299)
    public const string OidcNotConfigured = "SF-OIDC-201";
    public const string OidcDiscoveryFailed = "SF-OIDC-202";
    public const string OidcStateInvalidOrExpired = "SF-OIDC-203";
    public const string OidcTokenExchangeFailed = "SF-OIDC-204";
    public const string OidcAccountNotApproved = "SF-OIDC-205";
    public const string OidcPollSecretInvalid = "SF-OIDC-206";
    public const string OidcProxyHeaderMismatch = "SF-OIDC-208";

    // Profiles, Locks & PINs (300-399)
    public const string ProfileNotFound = "SF-PROF-300";
    public const string ProfileUnlinked = "SF-PROF-301";
    public const string ProfileJellyfinAuthFailed = "SF-PROF-302";
    public const string ProfileJellyfinUserDisabled = "SF-PROF-303";
    public const string ProfileAccountLocked = "SF-PROF-304";
    public const string ProfileAdminLinkForbidden = "SF-PROF-305";
    public const string ProfileValidationFailed = "SF-PROF-306";
    public const string ProfileActivationForbidden = "SF-PROF-307";
    public const string PinRequired = "SF-PIN-310";
    public const string AdultPinRequired = "SF-PIN-311";
    public const string PinInvalid = "SF-PIN-312";
    public const string PinLockedOut = "SF-PIN-313";

    // Seerr / Jellyseerr / Overseerr (400-499)
    public const string SeerrForbidden = "SF-SEERR-401";
    public const string SeerrUnreachable = "SF-SEERR-402";
    public const string SeerrTimeout = "SF-SEERR-403";
    public const string SeerrRequestFailed = "SF-SEERR-404";
    public const string SeerrQuotaExceeded = "SF-SEERR-405";
    public const string SeerrRateLimited = "SF-SEERR-406";

    // Temporary Guest Passes (500-599)
    public const string GuestPassDisabled = "SF-GUEST-501";
    public const string GuestPassInvalidOrExpired = "SF-GUEST-502";
    public const string GuestPassRateLimited = "SF-GUEST-503";
    public const string GuestPassRestricted = "SF-GUEST-504";
    public const string GuestPassAdminForbidden = "SF-GUEST-505";

    // Administration, Devices & Watch Together (600-699)
    public const string AdminRequired = "SF-ADMIN-601";
    public const string ConfigValidationFailed = "SF-ADMIN-602";
    public const string WatchPartyError = "SF-WP-620";
    public const string WatchPartyForbidden = "SF-WP-621";
    public const string WatchPartyNotFound = "SF-WP-622";

    // Hub Bootstrap & Generic Request/Server (700-799)
    public const string HubBootstrapFailed = "SF-HUB-701";
    public const string BadRequestPayload = "SF-REQ-740";
    public const string ForbiddenGeneric = "SF-REQ-743";
    public const string NotFoundGeneric = "SF-REQ-744";
    public const string RateLimitedGeneric = "SF-REQ-749";
    public const string InternalServerError = "SF-SRV-750";

    private static readonly Dictionary<string, string> BySymbolicCode = new(StringComparer.OrdinalIgnoreCase)
    {
        ["google_required"] = HouseholdSignInRequired,
        ["auth_required"] = HouseholdSignInRequired,
        ["jellyfin_auth_required"] = JellyfinSessionRequired,
        ["invalid_credentials"] = InvalidCredentials,
        ["login_locked"] = LoginRateLimited,
        ["google_disabled"] = GoogleSignInDisabled,
        ["google_unverified"] = GoogleTokenUnverified,
        ["not_approved"] = GoogleAccountNotApproved,
        ["standard_login_disabled"] = StandardLoginDisabled,
        ["admin_fallback_disabled"] = AdminFallbackDisabled,
        ["lan_only"] = AdminFallbackDisabled,
        ["remote_access_disabled"] = RemoteAccessDisabled,
        ["cross_origin_forbidden"] = CrossOriginForbidden,

        ["oidc_disabled"] = OidcNotConfigured,
        ["oidc_unconfigured"] = OidcNotConfigured,
        ["oidc_discovery_failed"] = OidcDiscoveryFailed,
        ["oidc_state_invalid"] = OidcStateInvalidOrExpired,
        ["oidc_handoff_expired"] = OidcStateInvalidOrExpired,
        ["oidc_exchange_failed"] = OidcTokenExchangeFailed,
        ["oidc_not_approved"] = OidcAccountNotApproved,
        ["oidc_poll_invalid"] = OidcPollSecretInvalid,

        ["profile_not_found"] = ProfileNotFound,
        ["profile_unlinked"] = ProfileUnlinked,
        ["auth_failed"] = ProfileJellyfinAuthFailed,
        ["user_disabled"] = ProfileJellyfinUserDisabled,
        ["google_lock"] = ProfileAccountLocked,
        ["google_locked"] = ProfileAccountLocked,
        ["google_lock_forbidden"] = ProfileAccountLocked,
        ["admin_link_forbidden"] = ProfileAdminLinkForbidden,
        ["link_change_forbidden"] = ProfileAdminLinkForbidden,
        ["admin_profile_required"] = ProfileActivationForbidden,
        ["profile_account_mismatch"] = ProfileActivationForbidden,
        ["profile_protection_required"] = ProfileActivationForbidden,
        ["invalid_link"] = ProfileValidationFailed,

        ["pin_required"] = PinRequired,
        ["adult_pin_required"] = AdultPinRequired,
        ["pin_invalid"] = PinInvalid,
        ["pin_locked"] = PinLockedOut,

        ["seerr_forbidden"] = SeerrForbidden,
        ["seerr_permission_denied"] = SeerrForbidden,
        ["seerr_cancel_forbidden"] = SeerrForbidden,
        ["seerr_unreachable"] = SeerrUnreachable,
        ["seerr_timeout"] = SeerrTimeout,
        ["seerr_request_failed"] = SeerrRequestFailed,
        ["seerr_cancel_failed"] = SeerrRequestFailed,
        ["seerr_quota_exceeded"] = SeerrQuotaExceeded,
        ["rate_limited"] = SeerrRateLimited,

        ["guest_passes_disabled"] = GuestPassDisabled,
        ["guest_invalid"] = GuestPassInvalidOrExpired,
        ["guest_expired"] = GuestPassInvalidOrExpired,
        ["guest_handoff_missing"] = GuestPassInvalidOrExpired,
        ["guest_locked"] = GuestPassRateLimited,
        ["guest_pass_restricted"] = GuestPassRestricted,
        ["guest_pass_permission_required"] = GuestPassRestricted,
        ["guest_profile_locked"] = GuestPassRestricted,
        ["guest_admin_forbidden"] = GuestPassAdminForbidden,

        ["admin_required"] = AdminRequired,
        ["admin_only"] = AdminRequired,
        ["boot_blocked"] = BootBundleBlocked,
        ["room_not_found"] = WatchPartyNotFound,
        ["host_only"] = WatchPartyForbidden,
        ["watch_party_disabled"] = WatchPartyForbidden,
        ["watchparty_disabled"] = WatchPartyForbidden,
        ["kids_forbidden"] = WatchPartyForbidden,
        ["invalid_item_id"] = BadRequestPayload,
        ["invalid_code"] = BadRequestPayload,
        ["code_expired"] = NotFoundGeneric,
        ["item_not_found"] = NotFoundGeneric,
    };

    public sealed record ErrorCodeInfo(
        [property: JsonPropertyName("code")] string Code,
        [property: JsonPropertyName("category")] string Category,
        [property: JsonPropertyName("title")] string Title,
        [property: JsonPropertyName("meaning")] string Meaning,
        [property: JsonPropertyName("howToFix")] string HowToFix);

    private static readonly IReadOnlyList<ErrorCodeInfo> CatalogEntries = new[]
    {
        // Boot & Bundle (001-099)
        new ErrorCodeInfo(BootBundleBlocked, "Boot", "UI Bundle Blocked or Timed Out", "ClientScript did not finish loading within 4.5 seconds (often caused by a browser script blocker, strict proxy CSP, or mismatched subpath rule).", "Check browser extensions, ensure your reverse proxy forwards /StreamFlix/*, or sign in via the Administrator Recovery prompt (?sf_admin_recovery=1) to run System Health Check."),

        // Auth & Household Session (100-199)
        new ErrorCodeInfo(HouseholdSignInRequired, "Auth", "Household Sign-In Required", "This device does not have an active signed StreamFlix household session yet (or the session expired or was revoked).", "Sign in on the StreamFlix gate using Google, Custom OIDC, Jellyfin Login, or Scan with Phone."),
        new ErrorCodeInfo(InvalidCredentials, "Auth", "Invalid Username or Password", "Jellyfin rejected the supplied username or password.", "Double-check your Jellyfin username and password, or reset the password in Jellyfin Dashboard -> Users."),
        new ErrorCodeInfo(LoginRateLimited, "Auth", "Sign-In Temporarily Rate-Limited", "Too many failed login or pairing attempts came from this IP address within 5 minutes.", "Wait for the lockout timer to expire, and ensure your reverse proxy forwards X-Forwarded-For so all users do not share one proxy IP."),
        new ErrorCodeInfo(GoogleSignInDisabled, "Auth", "Google Sign-In Disabled", "Google Sign-In is turned off or missing a Google OAuth Client ID.", "Enable Google Sign-In and paste your .apps.googleusercontent.com Client ID in Dashboard -> StreamFlix -> Sign-In & SSO."),
        new ErrorCodeInfo(GoogleTokenUnverified, "Auth", "Google Token Verification Failed", "Google rejected the OAuth token or the token was issued for a different Client ID.", "Ensure your browser URL is listed under Authorized JavaScript Origins and Redirect URIs in Google Cloud Console."),
        new ErrorCodeInfo(GoogleAccountNotApproved, "Auth", "Google Account Not on Allowlist", "Your Google email was verified, but it is not listed in Approved Google Accounts or locked to a profile.", "Ask the server administrator to add your Google email under Sign-In & SSO -> Approved Google Accounts."),
        new ErrorCodeInfo(StandardLoginDisabled, "Auth", "Standard Jellyfin Login Disabled", "Username/password household login is currently disabled in StreamFlix settings.", "Sign in with SSO/Guest Pass, or enable Jellyfin Username & Password Login in Sign-In & SSO."),
        new ErrorCodeInfo(AdminFallbackDisabled, "Auth", "Admin Fallback Restricted", "Admin-only fallback login is disabled or restricted to local LAN / Tailscale IPs.", "Connect from your home LAN/Tailscale or enable Admin-Only Password Fallback in Sign-In & SSO."),
        new ErrorCodeInfo(GateUnconfiguredOrOwnerUnprotected, "Auth", "Sign-In Gate or Admin Lock Warning", "Either no household sign-in method is enabled yet, or an Administrator-linked profile has no PIN or account lock.", "Run the Setup Wizard or add a PIN / Account Lock to the Owner profile in Manage Profiles."),
        new ErrorCodeInfo(JellyfinSessionRequired, "Auth", "Active Profile Session Required", "The underlying Jellyfin user token expired or was signed out on the server.", "Re-select your profile on 'Who's watching?' to mint a fresh Jellyfin token."),
        new ErrorCodeInfo(RemoteAccessDisabled, "Auth", "Remote WAN Access Disabled for User", "This Jellyfin user does not have 'Allow remote connections to this server' enabled.", "Connect from the local network or enable remote access for that user in Jellyfin Dashboard -> Users."),
        new ErrorCodeInfo(CrossOriginForbidden, "Auth", "Cross-Origin Request Blocked", "A state-changing StreamFlix request arrived from an untrusted external browser Origin or cross-site context.", "Open Jellyfin directly from its configured domain/LAN address and ensure your reverse proxy passes X-Forwarded-Host accurately."),

        // Custom OIDC (200-299)
        new ErrorCodeInfo(OidcNotConfigured, "OIDC", "OpenID Connect Not Configured", "Custom OIDC is off or missing its Issuer URL / Client ID.", "Configure OIDC Issuer URL and Client ID in Sign-In & SSO and click Test OIDC Discovery."),
        new ErrorCodeInfo(OidcDiscoveryFailed, "OIDC", "OIDC Discovery Unreachable", "The Jellyfin server could not reach your identity provider's .well-known/openid-configuration or JWKS keys.", "Verify container DNS/outbound HTTPS from the Jellyfin host to your OIDC provider (Authentik, Authelia, Pocket ID, Keycloak)."),
        new ErrorCodeInfo(OidcStateInvalidOrExpired, "OIDC", "OIDC Sign-In State Expired", "The 10-minute PKCE sign-in state expired or was opened in a different session.", "Start the SSO sign-in flow again from the StreamFlix Sign-In screen."),
        new ErrorCodeInfo(OidcTokenExchangeFailed, "OIDC", "OIDC Token Exchange Failed", "The identity provider rejected the authorization code or client secret during token exchange.", "Check your OIDC Client Secret and ensure the exact /StreamFlix/Oidc/Callback URI is registered in your OIDC provider."),
        new ErrorCodeInfo(OidcAccountNotApproved, "OIDC", "OIDC User Not on Allowlist", "OIDC allowlist enforcement is enabled and your verified email/username/sub is not listed.", "Add the user's email, username, or subject to Approved OIDC Users (or disable the allowlist if your IdP already restricts access)."),
        new ErrorCodeInfo(OidcPollSecretInvalid, "OIDC", "Desktop/TV Relay Secret Invalid", "The one-time desktop or TV sign-in relay token expired or was already claimed.", "Start sign-in again from the app or refresh the QR code."),
        new ErrorCodeInfo(OidcProxyHeaderMismatch, "OIDC", "Reverse Proxy HTTPS Header Missing", "Traffic reached Jellyfin over plain HTTP without X-Forwarded-Proto: https, causing http:// callback URLs.", "Configure your reverse proxy (Nginx, Caddy, Traefik, Cloudflare) to pass X-Forwarded-Proto and X-Forwarded-Host, and enable Known Proxies in Jellyfin Networking."),

        // Profiles & PINs (300-399)
        new ErrorCodeInfo(ProfileNotFound, "Profiles", "Profile Not Found", "The selected StreamFlix profile was deleted or no longer exists.", "Refresh the page and choose an active profile."),
        new ErrorCodeInfo(ProfileUnlinked, "Profiles", "Profile Missing Linked Jellyfin User", "This profile is not linked to an existing Jellyfin Server User (for example, after deleting a user in Jellyfin Dashboard).", "Open Dashboard -> StreamFlix -> System & Backup and click 'Repair Profile Links' (or re-link it in Manage Profiles)."),
        new ErrorCodeInfo(ProfileJellyfinAuthFailed, "Profiles", "Jellyfin Direct Session Failed", "Jellyfin could not create a session for the profile's linked server user.", "Verify the linked user is active in Jellyfin Dashboard -> Users and check Jellyfin server logs."),
        new ErrorCodeInfo(ProfileJellyfinUserDisabled, "Profiles", "Linked Jellyfin User Disabled", "The Jellyfin Server User mapped to this profile is currently disabled.", "Re-enable the user in Jellyfin Dashboard -> Users -> Profile."),
        new ErrorCodeInfo(ProfileAccountLocked, "Profiles", "Profile Locked to Another Account", "This profile is locked to a specific Google, OIDC, or Jellyfin account that does not match your signed-in identity.", "Sign out and sign back in with the account linked to that profile."),
        new ErrorCodeInfo(ProfileAdminLinkForbidden, "Profiles", "Administrator Account Required", "Only an active Jellyfin Administrator can create, delete, or re-link Administrator profiles.", "Switch to your Owner/Administrator profile first."),
        new ErrorCodeInfo(ProfileValidationFailed, "Profiles", "Profile Validation Error", "A profile setting (name, PIN format, bedtime HH:mm, or library list) failed validation.", "Ensure PINs are 4-8 digits and profile names are 1-40 characters."),
        new ErrorCodeInfo(ProfileActivationForbidden, "Profiles", "Profile Switch Not Permitted", "Your current sign-in session is not permitted to activate this profile (e.g. Admin profile or unguarded account with open OIDC).", "Sign in with the matching account or set a PIN/Account Lock on the profile."),
        new ErrorCodeInfo(PinRequired, "Profiles", "Profile PIN Required", "This profile is protected by a 4-8 digit PIN.", "Enter the profile's PIN to continue."),
        new ErrorCodeInfo(AdultPinRequired, "Profiles", "Adult PIN Required to Exit Kids Mode", "Kids Exit Lock is active on the current Kids profile.", "Enter any adult profile's PIN to exit Kids Mode."),
        new ErrorCodeInfo(PinInvalid, "Profiles", "Incorrect PIN", "The entered PIN did not match.", "Try again carefully or have a Jellyfin Administrator reset the profile PIN in Manage Profiles."),
        new ErrorCodeInfo(PinLockedOut, "Profiles", "PIN Pad Temporarily Locked", "Too many incorrect PIN attempts triggered brute-force protection.", "Wait 5 minutes before trying again."),

        // Seerr (400-499)
        new ErrorCodeInfo(SeerrForbidden, "Seerr", "Media Requests Not Permitted", "Media requests via Seerr are disabled for this profile, Kids profile, or Guest Pass, or the API key was rejected.", "Check Seerr permissions in Features & Requests and click 'Test Seerr Connection'."),
        new ErrorCodeInfo(SeerrUnreachable, "Seerr", "Seerr Server Unreachable", "The Jellyfin server could not connect to the configured Seerr / Jellyseerr URL.", "Ensure the Seerr URL (e.g. http://jellyseerr:5055) is reachable from inside the Jellyfin container/host."),
        new ErrorCodeInfo(SeerrTimeout, "Seerr", "Seerr Request Timed Out", "Seerr took too long while talking to TMDB, Radarr, or Sonarr.", "Retry in a moment and verify Radarr/Sonarr connectivity inside Seerr."),
        new ErrorCodeInfo(SeerrRequestFailed, "Seerr", "Seerr Request Rejected", "Seerr returned an error for this title or season request (for example, already requested or missing root folder).", "Open Seerr directly to check quality profiles and root folders."),
        new ErrorCodeInfo(SeerrQuotaExceeded, "Seerr", "7-Day Request Quota Reached", "This profile has used all of its allowed media requests for the rolling 7-day window.", "Wait for older requests to age past 7 days or raise the profile's quota in Manage Profiles."),
        new ErrorCodeInfo(SeerrRateLimited, "Seerr", "Too Many Requests Submitted", "Burst rate limit triggered due to rapid request submissions.", "Wait a minute before submitting more media requests."),

        // Guest Passes (500-599)
        new ErrorCodeInfo(GuestPassDisabled, "Guest Pass", "Guest Passes Disabled", "Temporary Guest Passes are turned off on this server.", "Enable Temporary Guest Passes in Dashboard -> StreamFlix -> Features & Requests."),
        new ErrorCodeInfo(GuestPassInvalidOrExpired, "Guest Pass", "Guest Pass Invalid, Revoked, or Expired", "The Guest Pass link/code has expired, reached its device cap, or was revoked by the host.", "Ask the server host to generate a fresh Guest Pass QR or invite link."),
        new ErrorCodeInfo(GuestPassRateLimited, "Guest Pass", "Guest Pass Attempts Rate-Limited", "Too many invalid Guest Pass codes were tried from this IP.", "Wait 5 minutes and paste the exact invite link or code."),
        new ErrorCodeInfo(GuestPassRestricted, "Guest Pass", "Action Restricted on Guest Pass", "Temporary Guest Passes are locked to one viewer profile and cannot change household profiles, settings, or layout.", "Sign in with a full household account to manage profiles or preferences."),
        new ErrorCodeInfo(GuestPassAdminForbidden, "Guest Pass", "Guest Pass Cannot Target Admin", "For security, Guest Passes can never be linked to a Jellyfin Administrator profile.", "Assign the Guest Pass to a standard non-admin viewer profile."),

        // Admin & Watch Together (600-699)
        new ErrorCodeInfo(AdminRequired, "Admin", "Administrator Privileges Required", "This action or page is restricted to an active Jellyfin Administrator.", "Switch to your Owner / Administrator profile first."),
        new ErrorCodeInfo(ConfigValidationFailed, "Admin", "Configuration Save Validation Failed", "One or more settings sent to AdminConfig were invalid or malformed.", "Review highlighted fields in StreamFlix Settings and save again."),
        new ErrorCodeInfo(WatchPartyError, "Watch Together", "Watch Together Error", "Could not create or update the Watch Together room.", "Verify Watch Together is enabled and try starting the room again."),
        new ErrorCodeInfo(WatchPartyForbidden, "Watch Together", "Watch Together Action Locked", "Playback controls in this room are locked to the room host (or Watch Together is disabled for Kids).", "Ask the room host to unlock guest controls or control playback."),
        new ErrorCodeInfo(WatchPartyNotFound, "Watch Together", "Watch Together Room Closed", "That Watch Together room code was not found or has ended.", "Ask the host for the active room link or start a new Watch Together room."),

        // Hub & Generic (700-799)
        new ErrorCodeInfo(HubBootstrapFailed, "System", "Home Hub Bootstrap Failed", "StreamFlix could not load initial library data from Jellyfin.", "Run the 10-Point Health Check in System & Backup and verify your profile's Jellyfin user has library access."),
        new ErrorCodeInfo(BadRequestPayload, "System", "Malformed Request Payload", "The server rejected a request because a required parameter or JSON field was missing or invalid.", "Refresh the browser tab so your cached UI bundle matches the server version."),
        new ErrorCodeInfo(ForbiddenGeneric, "System", "Access Denied (HTTP 403)", "Your current profile or session does not have permission for this resource.", "Check profile parental/library restrictions or switch to an authorized profile."),
        new ErrorCodeInfo(NotFoundGeneric, "System", "Item or Endpoint Not Found (HTTP 404)", "The requested media item was removed from Jellyfin, or a reverse proxy blocked a /StreamFlix/* route.", "Rescan libraries if media moved, and confirm /StreamFlix/* routes reach Jellyfin."),
        new ErrorCodeInfo(RateLimitedGeneric, "System", "Rate Limit Reached (HTTP 429)", "Too many requests were sent in a short window.", "Wait a moment and retry."),
        new ErrorCodeInfo(InternalServerError, "System", "Server Error (HTTP 500)", "An unexpected exception occurred on the Jellyfin server or upstream proxy.", "Copy the diagnostic report and check Jellyfin Dashboard -> Logs for lines starting with 'StreamFlix:'."),
    };

    public static IReadOnlyList<ErrorCodeInfo> GetCatalog() => CatalogEntries;

    public static string Resolve(string? symbolicCode, int statusCode, string? routePath = null)
    {
        if (!string.IsNullOrWhiteSpace(symbolicCode) && BySymbolicCode.TryGetValue(symbolicCode.Trim(), out var mapped))
        {
            return mapped;
        }

        var path = (routePath ?? string.Empty).ToLowerInvariant();
        if (path.Contains("/auth/tvpair/", StringComparison.Ordinal))
        {
            return statusCode switch
            {
                400 => BadRequestPayload,
                401 => HouseholdSignInRequired,
                403 => ForbiddenGeneric,
                404 => NotFoundGeneric,
                429 => LoginRateLimited,
                _ => InternalServerError,
            };
        }

        if (path.Contains("/seerr/", StringComparison.Ordinal))
        {
            return statusCode switch
            {
                401 => HouseholdSignInRequired,
                403 => SeerrForbidden,
                429 => SeerrQuotaExceeded,
                504 => SeerrTimeout,
                >= 500 => SeerrUnreachable,
                _ => SeerrRequestFailed,
            };
        }

        if (path.Contains("/oidc/", StringComparison.Ordinal))
        {
            return statusCode switch
            {
                401 or 403 => OidcAccountNotApproved,
                400 => OidcStateInvalidOrExpired,
                _ => OidcTokenExchangeFailed,
            };
        }

        if (path.Contains("/guest", StringComparison.Ordinal))
        {
            return statusCode switch
            {
                429 => GuestPassRateLimited,
                403 => GuestPassRestricted,
                _ => GuestPassInvalidOrExpired,
            };
        }

        if (path.Contains("/watchparty", StringComparison.Ordinal))
        {
            return statusCode switch
            {
                404 => WatchPartyNotFound,
                403 => WatchPartyForbidden,
                _ => WatchPartyError,
            };
        }

        if (path.Contains("/profiles", StringComparison.Ordinal))
        {
            return statusCode switch
            {
                404 => ProfileNotFound,
                409 => ProfileUnlinked,
                429 => PinLockedOut,
                403 => PinInvalid,
                _ => ProfileValidationFailed,
            };
        }

        if (path.Contains("/adminconfig", StringComparison.Ordinal))
        {
            return statusCode == 403 ? AdminRequired : ConfigValidationFailed;
        }

        if (path.Contains("/hub/bootstrap", StringComparison.Ordinal))
        {
            return statusCode == 401 ? HouseholdSignInRequired : HubBootstrapFailed;
        }

        return statusCode switch
        {
            400 => BadRequestPayload,
            401 => HouseholdSignInRequired,
            403 => ForbiddenGeneric,
            404 => NotFoundGeneric,
            429 => RateLimitedGeneric,
            _ => InternalServerError,
        };
    }
}

/// <summary>
/// Automatically enriches all non-2xx JSON responses on <c>StreamFlixController</c> with a canonical
/// <c>errorCode</c> (<c>SF-xxx-NNN</c>) while preserving every existing response property intact.
/// </summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class StreamFlixErrorEnvelopeAttribute : ResultFilterAttribute
{
    public override void OnResultExecuting(ResultExecutingContext context)
    {
        if (context.Result is not ObjectResult objResult || objResult.Value == null)
        {
            base.OnResultExecuting(context);
            return;
        }

        var statusCode = objResult.StatusCode ?? context.HttpContext.Response.StatusCode;
        var val = objResult.Value;
        if (val is string || val is byte[] || val is IDictionary<string, object?>)
        {
            base.OnResultExecuting(context);
            return;
        }

        var props = val.GetType().GetProperties(BindingFlags.Public | BindingFlags.Instance);
        if (props.Length == 0)
        {
            base.OnResultExecuting(context);
            return;
        }

        bool? okField = null;
        string? symbolicCode = null;
        string? kindField = null;
        var hasErrorCodeAlready = false;

        foreach (var p in props)
        {
            if (string.Equals(p.Name, "errorCode", StringComparison.OrdinalIgnoreCase))
            {
                hasErrorCodeAlready = true;
            }
            else if (string.Equals(p.Name, "code", StringComparison.OrdinalIgnoreCase))
            {
                symbolicCode = p.GetValue(val) as string;
            }
            else if (string.Equals(p.Name, "kind", StringComparison.OrdinalIgnoreCase))
            {
                kindField = p.GetValue(val) as string;
            }
            else if (string.Equals(p.Name, "ok", StringComparison.OrdinalIgnoreCase) && p.GetValue(val) is bool b1)
            {
                okField = b1;
            }
            else if (string.Equals(p.Name, "verified", StringComparison.OrdinalIgnoreCase) && p.GetValue(val) is bool b2 && okField == null)
            {
                okField = b2;
            }
        }

        var isNormalNegativeLookup = statusCode < 400
            && string.IsNullOrEmpty(symbolicCode)
            && string.Equals(kindField, "none", StringComparison.OrdinalIgnoreCase);
        var isErrorPayload = statusCode >= 400 || (okField == false && !isNormalNegativeLookup);
        if (!isErrorPayload || hasErrorCodeAlready)
        {
            base.OnResultExecuting(context);
            return;
        }

        var dict = new Dictionary<string, object?>(props.Length + 3, StringComparer.Ordinal);
        foreach (var p in props)
        {
            if (!p.CanRead || p.GetIndexParameters().Length > 0)
            {
                continue;
            }

            var explicitJsonName = p.GetCustomAttribute<JsonPropertyNameAttribute>()?.Name;
            var camelName = !string.IsNullOrWhiteSpace(explicitJsonName)
                ? explicitJsonName!
                : JsonNamingPolicy.CamelCase.ConvertName(p.Name);
            dict[camelName] = p.GetValue(val);
        }

        var resolvedCode = StreamFlixErrorCodes.Resolve(
            symbolicCode,
            statusCode >= 400 ? statusCode : 400,
            context.HttpContext.Request.Path.Value);

        if (!dict.ContainsKey("code") && !string.IsNullOrEmpty(symbolicCode))
        {
            dict["code"] = symbolicCode;
        }

        dict["errorCode"] = resolvedCode;
        dict["httpStatus"] = statusCode >= 400 ? statusCode : 200;
        objResult.Value = dict;

        base.OnResultExecuting(context);
    }
}

/// <summary>
/// Blocks cross-site / cross-origin state-changing requests (<c>POST</c>, <c>PUT</c>, <c>DELETE</c>, <c>PATCH</c>)
/// against <c>/StreamFlix/*</c> endpoints — protecting LAN-bypassed households, OIDC handoff cookies, and Guest Pass cookies against CSRF.
/// </summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class StreamFlixSameOriginGuardAttribute : ActionFilterAttribute
{
    public override void OnActionExecuting(ActionExecutingContext context)
    {
        var req = context.HttpContext.Request;
        if (HttpMethods.IsGet(req.Method) || HttpMethods.IsHead(req.Method) || HttpMethods.IsOptions(req.Method))
        {
            base.OnActionExecuting(context);
            return;
        }

        if (!IsSameOriginOrNativeRequest(
            req.Host.Value,
            req.Headers["X-Forwarded-Host"].ToString(),
            req.Headers["Origin"].ToString(),
            req.Headers["Sec-Fetch-Site"].ToString()))
        {
            context.Result = new ObjectResult(new
            {
                ok = false,
                verified = false,
                code = "cross_origin_forbidden",
                errorCode = StreamFlixErrorCodes.CrossOriginForbidden,
                message = "Cross-origin state-changing request rejected for security.",
            })
            {
                StatusCode = StatusCodes.Status403Forbidden,
            };
            return;
        }

        base.OnActionExecuting(context);
    }

    public static bool IsSameOriginOrNativeRequest(
        string? requestHost,
        string? forwardedHost,
        string? originHeader,
        string? secFetchSiteHeader)
    {
        var secSite = (secFetchSiteHeader ?? string.Empty).Trim();
        if (string.Equals(secSite, "cross-site", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var origin = (originHeader ?? string.Empty).Trim();
        if (string.IsNullOrEmpty(origin))
        {
            return true;
        }

        // Sandboxed cross-site iframes send literal "Origin: null"
        if (string.Equals(origin, "null", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        // Native desktop/mobile WebView shells (e.g. JMP file://, qrc://, capacitor://, tauri://)
        if (origin.StartsWith("file:", StringComparison.OrdinalIgnoreCase)
            || origin.StartsWith("qrc:", StringComparison.OrdinalIgnoreCase)
            || origin.StartsWith("app:", StringComparison.OrdinalIgnoreCase)
            || origin.StartsWith("capacitor:", StringComparison.OrdinalIgnoreCase)
            || origin.StartsWith("tauri:", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (!Uri.TryCreate(origin, UriKind.Absolute, out var originUri))
        {
            return false;
        }

        var originAuth = originUri.Authority;
        var reqHostClean = (requestHost ?? string.Empty).Trim();
        if (!string.IsNullOrEmpty(reqHostClean) && AuthoritiesMatch(originUri, reqHostClean))
        {
            return true;
        }

        if (!string.IsNullOrWhiteSpace(forwardedHost))
        {
            foreach (var fh in forwardedHost.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (AuthoritiesMatch(originUri, fh))
                {
                    return true;
                }
            }
        }

        return string.IsNullOrEmpty(reqHostClean) && !string.IsNullOrEmpty(originAuth);
    }

    private static bool AuthoritiesMatch(Uri originUri, string candidateHostPort)
    {
        if (string.Equals(originUri.Authority, candidateHostPort, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        // Handle default port normalization when proxy strips :443 or :80 from Host header
        if (originUri.IsDefaultPort && string.Equals(originUri.Host, candidateHostPort, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (Uri.TryCreate($"{originUri.Scheme}://{candidateHostPort}", UriKind.Absolute, out var candUri))
        {
            return string.Equals(originUri.Host, candUri.Host, StringComparison.OrdinalIgnoreCase)
                && originUri.Port == candUri.Port;
        }

        return false;
    }
}
