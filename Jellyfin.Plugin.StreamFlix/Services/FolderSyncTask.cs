using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using MediaBrowser.Model.Tasks;

namespace Jellyfin.Plugin.StreamFlix.Services;

public sealed class FolderSyncTask : IScheduledTask
{
    private readonly FolderManagementService _folderService;
    public FolderSyncTask(FolderManagementService folderService) => _folderService = folderService;
    public string Name => "ChillFlix Subfolder Library Sync";
    public string Key => "ChillFlixSubfolderLibrarySync";
    public string Description => "Scans watched parent directories configured in ChillFlix and creates missing Jellyfin libraries for each subfolder.";
    public string Category => "ChillFlix";
    public async Task ExecuteAsync(IProgress<double> progress, CancellationToken cancellationToken) { progress?.Report(10); await _folderService.SyncAllAsync(cancellationToken).ConfigureAwait(false); progress?.Report(100); }
    public IEnumerable<TaskTriggerInfo> GetDefaultTriggers() => Array.Empty<TaskTriggerInfo>();
}