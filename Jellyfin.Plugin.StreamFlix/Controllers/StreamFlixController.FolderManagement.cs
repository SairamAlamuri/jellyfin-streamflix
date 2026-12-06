using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Mime;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.StreamFlix.Configuration;
using Jellyfin.Plugin.StreamFlix.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.StreamFlix.Controllers;

public partial class StreamFlixController
{
    [HttpGet("FolderManagement/Status")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> GetFolderManagementStatus()
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller)) return Unauthorized(new { error = "Admin access required." });

        var folderService = HttpContext.RequestServices.GetRequiredService<FolderManagementService>();
        return Ok(new { autoSyncFoldersOnSave = config.AutoSyncFoldersOnSave, watchedFolders = config.WatchedFolders ?? new List<WatchedFolderRule>(), libraries = folderService.GetVirtualLibraries(config) });
    }

    [HttpPost("FolderManagement/Save")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> SaveFolderManagementConfig([FromBody] SaveFolderRulesRequest? request, CancellationToken cancellationToken)
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller)) return Unauthorized(new { error = "Admin access required." });
        if (request == null) return BadRequest(new { error = "Invalid payload." });

        config.AutoSyncFoldersOnSave = request.AutoSyncFoldersOnSave;
        config.WatchedFolders = (request.WatchedFolders ?? new List<WatchedFolderRule>())
            .Where(r => r != null && !string.IsNullOrWhiteSpace(r.ParentPath))
            .Select(r => new WatchedFolderRule
            {
                Id = string.IsNullOrWhiteSpace(r.Id) ? Guid.NewGuid().ToString("N") : r.Id.Trim(),
                ParentPath = r.ParentPath.Trim(),
                CollectionType = string.IsNullOrWhiteSpace(r.CollectionType) ? "movies" : r.CollectionType.Trim().ToLowerInvariant(),
                NamePrefix = (r.NamePrefix ?? string.Empty).Trim(),
                Enabled = r.Enabled
            }).ToList();

        Plugin.Instance?.SaveConfiguration();
        var folderService = HttpContext.RequestServices.GetRequiredService<FolderManagementService>();
        var syncReport = config.AutoSyncFoldersOnSave ? await folderService.SyncAllAsync(cancellationToken).ConfigureAwait(false) : null;
        return Ok(new { saved = true, autoSyncFoldersOnSave = config.AutoSyncFoldersOnSave, watchedFolders = config.WatchedFolders, syncReport, libraries = folderService.GetVirtualLibraries(config) });
    }

    [HttpPost("FolderManagement/Sync")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> SyncWatchedFoldersNow(CancellationToken cancellationToken)
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller)) return Unauthorized(new { error = "Admin access required." });

        var folderService = HttpContext.RequestServices.GetRequiredService<FolderManagementService>();
        var syncReport = await folderService.SyncAllAsync(cancellationToken).ConfigureAwait(false);
        return Ok(new { syncReport, libraries = folderService.GetVirtualLibraries(config) });
    }

    [HttpPost("FolderManagement/Delete")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> DeleteManagedLibraries([FromBody] DeleteLibrariesRequest? request, CancellationToken cancellationToken)
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller)) return Unauthorized(new { error = "Admin access required." });

        var folderService = HttpContext.RequestServices.GetRequiredService<FolderManagementService>();
        var deleteReport = await folderService.DeleteLibrariesAsync(request?.LibraryNames ?? new List<string>(), cancellationToken).ConfigureAwait(false);
        return Ok(new { deleteReport, libraries = folderService.GetVirtualLibraries(config) });
    }
}

public sealed class SaveFolderRulesRequest { public bool AutoSyncFoldersOnSave { get; set; } public List<WatchedFolderRule>? WatchedFolders { get; set; } }
public sealed class DeleteLibrariesRequest { public List<string>? LibraryNames { get; set; } }