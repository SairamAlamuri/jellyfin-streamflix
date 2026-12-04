## Summary

Briefly describe the bug fix, security hardening, or stability improvement in this pull request.

> **Note (`1.0.x` Stable):** Pull requests targeting the `1.0.x` stable line (`v1.0.0` / `1.0.1.0`) should focus on bug fixes, security hardening, multi-ABI compatibility, tests, or documentation rather than new features.

## Related Issue / `SF-*` Error Code

- Closes #

## Verification Checklist

- [ ] Builds cleanly across all 3 Jellyfin ABIs (`jf12`, `jf1011`, `jf109`)
- [ ] `dotnet test Jellyfin.Plugin.StreamFlix.Tests/Jellyfin.Plugin.StreamFlix.Tests.csproj -c Release` passes
- [ ] `node tests/smoke-ui-state.mjs` passes
- [ ] Zero third-party runtime CDN fetches or external frontend dependencies introduced
- [ ] Relevant documentation in `docs/wiki/` updated (if applicable)
