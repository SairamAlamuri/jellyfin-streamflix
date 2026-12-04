using System.Linq;
using Jellyfin.Plugin.StreamFlix.Configuration;
using Jellyfin.Plugin.StreamFlix.Controllers;
using Xunit;

namespace Jellyfin.Plugin.StreamFlix.Tests;

public class StreamFlixControllerHardeningTests
{
    private const string SeerrA = "https://seerr.example.com";
    private const string SeerrB = "https://attacker.example.net";

    [Fact]
    public void ClientApiRateBucketKey_IsScopedPerAction()
    {
        var poll = StreamFlixController.BuildClientApiRateBucketKey("203.0.113.9", "auth", "ClientApiPollDeviceCode");
        var activate = StreamFlixController.BuildClientApiRateBucketKey("203.0.113.9", "auth", "ClientApiActivateProfile");

        Assert.NotEqual(poll, activate);
        Assert.Equal(poll, StreamFlixController.BuildClientApiRateBucketKey("203.0.113.9", "auth", "ClientApiPollDeviceCode"));
        Assert.Equal("203.0.113.9:base:any", StreamFlixController.BuildClientApiRateBucketKey("203.0.113.9", null, null));
        Assert.Equal("203.0.113.9:auth:any", StreamFlixController.BuildClientApiRateBucketKey("203.0.113.9", "auth", " "));
    }

    [Fact]
    public void ClientApiRateLimiter_PollingNeverStarvesOtherActionsInSameScope()
    {
        // Unique client key; no global reset, so this stays safe alongside other limiter tests running in parallel.
        var client = "198.51.100.231:h8-" + System.Guid.NewGuid().ToString("N");
        var poll = StreamFlixController.BuildClientApiRateBucketKey(client, "auth", "ClientApiPollDeviceCode");
        var activate = StreamFlixController.BuildClientApiRateBucketKey(client, "auth", "ClientApiActivateProfile");

        // 4x the cap: even if a concurrent test resets the shared map up to twice, the poll bucket still trips.
        var pollResults = Enumerable.Range(0, 12).Select(_ => StreamFlixController.AllowClientApiRate(poll, maxPerMinute: 3, out _)).ToList();
        Assert.Contains(false, pollResults);

        Assert.True(StreamFlixController.AllowClientApiRate(activate, maxPerMinute: 3, out var retry));
        Assert.Equal(0, retry);
    }

    [Theory]
    [InlineData("", "")]
    [InlineData(null, null)]
    [InlineData("   ", SeerrA)]
    [InlineData(SeerrA, "")]
    [InlineData("not a url", "not a url")]
    public void HasSameUrlOrigin_RejectsEmptyOrInvalidUrls(string? a, string? b)
    {
        Assert.False(StreamFlixController.HasSameUrlOrigin(a, b));
    }

    [Theory]
    [InlineData("", "", false)]
    [InlineData(null, "  ", false)]
    [InlineData(SeerrA, SeerrA + "/api/v1", false)]
    [InlineData("HTTPS://SEERR.EXAMPLE.COM", SeerrA + ":443/", false)]
    [InlineData("not a url", "not a url", false)]
    [InlineData("", SeerrA, true)]
    [InlineData(SeerrA, "", true)]
    [InlineData(SeerrA, SeerrB, true)]
    [InlineData(SeerrA, "http://seerr.example.com", true)]
    public void IsUrlOriginChange_TreatsEmptyTransitionsAsOriginChanges(string? previous, string? next, bool expected)
    {
        Assert.Equal(expected, StreamFlixController.IsUrlOriginChange(previous, next));
    }

    [Theory]
    // Explicit clear always wins.
    [InlineData("stored", "new-secret", true, SeerrA, SeerrA, "")]
    // An explicitly supplied secret is stored (trimmed) even across an origin change.
    [InlineData("stored", "  new-secret ", false, SeerrA, SeerrB, "new-secret")]
    // Kept (empty / __KEEP__) only while the origin is unchanged.
    [InlineData("stored", "__KEEP__", false, SeerrA, SeerrA + "/", "stored")]
    [InlineData("stored", null, false, SeerrA, SeerrA, "stored")]
    [InlineData("stored", "__KEEP__", false, SeerrA, SeerrB, "")]
    [InlineData("stored", "", false, SeerrA, SeerrB, "")]
    // SEC-04 two-step: clearing the URL drops the secret, so re-pointing it later cannot reuse it.
    [InlineData("stored", "__KEEP__", false, SeerrA, "", "")]
    [InlineData("stored", null, false, "", SeerrB, "")]
    public void ResolveUrlBoundSecret_DropsStoredSecretOnOriginChange(
        string? stored, string? supplied, bool clear, string? previousUrl, string? nextUrl, string expected)
    {
        Assert.Equal(expected, StreamFlixController.ResolveUrlBoundSecret(stored, supplied, clear, previousUrl, nextUrl));
    }

    [Fact]
    public void RequiresKidsExitAdultPin_ClosesTwoHopKidsExitBypass()
    {
        var kidsLocked = new StreamFlixProfileConfig { Id = "kids-a", IsKids = true, KidsExitPinRequired = true };
        var kidsOpen = new StreamFlixProfileConfig { Id = "kids-b", IsKids = true, KidsExitPinRequired = false };
        var kidsLocked2 = new StreamFlixProfileConfig { Id = "kids-c", IsKids = true, KidsExitPinRequired = true };
        var adultOpen = new StreamFlixProfileConfig { Id = "adult", IsKids = false, PinCode = string.Empty };
        var adultPinned = new StreamFlixProfileConfig { Id = "adult-pin", IsKids = false, PinCode = "hashed-pin" };

        // First hop A -> exit-unpinned Kids B now needs the adult PIN (previously free).
        Assert.True(StreamFlixController.RequiresKidsExitAdultPin(kidsLocked, kidsOpen));
        Assert.True(StreamFlixController.RequiresKidsExitAdultPin(kidsLocked, adultOpen));

        // Profile's own PIN suffices for adults; another exit-locked Kids profile keeps the child contained.
        Assert.False(StreamFlixController.RequiresKidsExitAdultPin(kidsLocked, adultPinned));
        Assert.False(StreamFlixController.RequiresKidsExitAdultPin(kidsLocked, kidsLocked2));

        // Re-activating the same profile, or leaving a Kids profile without the exit lock, needs nothing.
        Assert.False(StreamFlixController.RequiresKidsExitAdultPin(kidsLocked, kidsLocked));
        Assert.False(StreamFlixController.RequiresKidsExitAdultPin(kidsOpen, adultOpen));
        Assert.False(StreamFlixController.RequiresKidsExitAdultPin(null, adultOpen));
        Assert.False(StreamFlixController.RequiresKidsExitAdultPin(adultPinned, adultOpen));
    }

    [Fact]
    public void HandoffCookies_UseHostPrefixWithRfc6265bisAttributesOnHttpsOnly()
    {
        Assert.Equal("__Host-sf_oidc_handoff", StreamFlixController.ResolveHandoffCookieName("sf_oidc_handoff", isHttps: true));
        Assert.Equal("__Host-sf_oidc_handoff", StreamFlixController.ResolveHandoffCookieName("__Host-sf_oidc_handoff", isHttps: true));
        Assert.Equal("sf_oidc_handoff", StreamFlixController.ResolveHandoffCookieName("sf_oidc_handoff", isHttps: false));
        Assert.Equal("sf_oidc_handoff", StreamFlixController.ResolveHandoffCookieName("__Host-sf_oidc_handoff", isHttps: false));
        Assert.Equal(string.Empty, StreamFlixController.ResolveHandoffCookieName(string.Empty, isHttps: true));
        Assert.Equal(string.Empty, StreamFlixController.ResolveHandoffCookieName("__Host-", isHttps: true));

        var httpsOpts = StreamFlixController.BuildHandoffCookieOptions("/StreamFlix/Oidc", isHttps: true, TimeSpan.FromSeconds(75));
        Assert.True(httpsOpts.Secure);
        Assert.True(httpsOpts.HttpOnly);
        Assert.Equal("/", httpsOpts.Path);
        Assert.Null(httpsOpts.Domain);
        Assert.Equal(Microsoft.AspNetCore.Http.SameSiteMode.Lax, httpsOpts.SameSite);
        Assert.Equal(TimeSpan.FromSeconds(75), httpsOpts.MaxAge);

        var httpOpts = StreamFlixController.BuildHandoffCookieOptions("/jellyfin/StreamFlix/Guest", isHttps: false, TimeSpan.FromSeconds(90));
        Assert.False(httpOpts.Secure);
        Assert.True(httpOpts.HttpOnly);
        Assert.Equal("/jellyfin/StreamFlix/Guest", httpOpts.Path);
        Assert.Null(httpOpts.Domain);
        Assert.Equal(TimeSpan.FromSeconds(90), httpOpts.MaxAge);
    }

    [Fact]
    public void ReadHandoffCookie_RejectsUnprefixedCookieOverHttps()
    {
        Assert.Null(CreateController("https", "", "sf_oidc_handoff=tossed").ReadHandoffCookie("sf_oidc_handoff"));
        Assert.Equal("good", CreateController("https", "", "sf_oidc_handoff=tossed; __Host-sf_oidc_handoff=good").ReadHandoffCookie("sf_oidc_handoff"));
        Assert.Equal("plain", CreateController("http", "", "sf_oidc_handoff=plain").ReadHandoffCookie("sf_oidc_handoff"));
    }

    [Fact]
    public void DeleteHandoffCookie_KeepsBaseAndScopedPathDeletions()
    {
        var http = CreateController("http", "/jellyfin");
        http.DeleteHandoffCookie("sf_guest_handoff", "/StreamFlix/Guest");
        var httpCookies = SetCookies(http);
        Assert.Equal(2, httpCookies.Length);
        Assert.Contains(httpCookies, c => c.StartsWith("sf_guest_handoff=;", StringComparison.Ordinal) && HasAttribute(c, "path=/jellyfin"));
        Assert.Contains(httpCookies, c => c.StartsWith("sf_guest_handoff=;", StringComparison.Ordinal) && HasAttribute(c, "path=/jellyfin/StreamFlix/Guest"));

        var https = CreateController("https", "");
        https.DeleteHandoffCookie("__Host-sf_guest_handoff", "/StreamFlix/Guest");
        var httpsCookies = SetCookies(https);
        Assert.Equal(3, httpsCookies.Length);
        Assert.Contains(httpsCookies, c => c.StartsWith("__Host-sf_guest_handoff=;", StringComparison.Ordinal) && HasAttribute(c, "path=/") && HasAttribute(c, "secure"));
        Assert.Contains(httpsCookies, c => c.StartsWith("sf_guest_handoff=;", StringComparison.Ordinal) && HasAttribute(c, "path=/"));
        Assert.Contains(httpsCookies, c => c.StartsWith("sf_guest_handoff=;", StringComparison.Ordinal) && HasAttribute(c, "path=/StreamFlix/Guest"));
    }

    [Fact]
    public void AppendHandoffCookie_RetiresLegacyVariantsWithoutConflictingTargetDeletion()
    {
        var https = CreateController("https", "", "sf_oidc_handoff=legacy");
        https.AppendHandoffCookie("sf_oidc_handoff", "v", "/StreamFlix/Oidc", TimeSpan.FromSeconds(75));
        var httpsCookies = SetCookies(https);
        Assert.Equal(3, httpsCookies.Length);
        var hostCookie = Assert.Single(httpsCookies, c => c.StartsWith("__Host-sf_oidc_handoff=", StringComparison.Ordinal));
        Assert.StartsWith("__Host-sf_oidc_handoff=v;", hostCookie, StringComparison.Ordinal);
        Assert.True(HasAttribute(hostCookie, "path=/") && HasAttribute(hostCookie, "secure") && HasAttribute(hostCookie, "max-age=75"));
        Assert.Contains(httpsCookies, c => c.StartsWith("sf_oidc_handoff=;", StringComparison.Ordinal) && HasAttribute(c, "path=/"));
        Assert.Contains(httpsCookies, c => c.StartsWith("sf_oidc_handoff=;", StringComparison.Ordinal) && HasAttribute(c, "path=/StreamFlix/Oidc"));

        var http = CreateController("http", "/jellyfin", "sf_oidc_handoff=legacy");
        http.AppendHandoffCookie("sf_oidc_handoff", "v", "/StreamFlix/Oidc", TimeSpan.FromSeconds(75));
        var httpCookies = SetCookies(http);
        Assert.Equal(2, httpCookies.Length);
        Assert.Contains(httpCookies, c => c.StartsWith("sf_oidc_handoff=;", StringComparison.Ordinal) && HasAttribute(c, "path=/jellyfin"));
        var scoped = Assert.Single(httpCookies, c => HasAttribute(c, "path=/jellyfin/StreamFlix/Oidc"));
        Assert.StartsWith("sf_oidc_handoff=v;", scoped, StringComparison.Ordinal);
        Assert.False(HasAttribute(scoped, "secure"));
    }

    private static StreamFlixController CreateController(string scheme, string pathBase, string? cookieHeader = null)
    {
        var ctx = new Microsoft.AspNetCore.Http.DefaultHttpContext();
        ctx.Request.Scheme = scheme;
        ctx.Request.PathBase = pathBase;
        if (cookieHeader != null)
        {
            ctx.Request.Headers["Cookie"] = cookieHeader;
        }

        return new StreamFlixController(null!, null!, null!, null!, null!, null!, null!)
        {
            ControllerContext = new Microsoft.AspNetCore.Mvc.ControllerContext { HttpContext = ctx },
        };
    }

    private static string[] SetCookies(StreamFlixController controller)
        => controller.Response.Headers["Set-Cookie"].Select(v => v ?? string.Empty).ToArray();

    private static bool HasAttribute(string setCookie, string attribute)
        => setCookie.Split("; ").Skip(1).Contains(attribute, StringComparer.OrdinalIgnoreCase);
}
