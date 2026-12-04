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
}
