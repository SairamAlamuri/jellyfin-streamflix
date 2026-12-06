using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.StreamFlix.Configuration;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.StreamFlix.Services;

public sealed partial class FolderManagementService
{
    private readonly ILibraryManager _libraryManager;
    private readonly ILogger<FolderManagementService> _logger;

    public FolderManagementService(ILibraryManager libraryManager, ILogger<FolderManagementService> logger)
    {
        _libraryManager = libraryManager;
        _logger = logger;
    }

    public async Task<FolderSyncReport> SyncAllAsync(CancellationToken cancellationToken)
    {
        var config = Plugin.Instance?.Configuration;
        var report = new FolderSyncReport();
        if (config?.WatchedFolders == null || config.WatchedFolders.Count == 0) return report;

        var existingFolders = _libraryManager.GetVirtualFolders() ?? new List<MediaBrowser.Model.Entities.VirtualFolderInfo>();
        var existingNames = new HashSet<string>(existingFolders.Select(f => f.Name ?? string.Empty), StringComparer.OrdinalIgnoreCase);
        var existingPaths = new HashSet<string>(
            existingFolders.SelectMany(f => f.Locations ?? Array.Empty<string>()).Select(NormalizePath),
            StringComparer.OrdinalIgnoreCase);

        foreach (var rule in config.WatchedFolders.Where(r => r != null && r.Enabled && !string.IsNullOrWhiteSpace(r.ParentPath)))
        {
            cancellationToken.ThrowIfCancellationRequested();
            var parent = rule.ParentPath.Trim();
            if (!Directory.Exists(parent)) { report.Errors.Add($"Parent directory not found: {parent}"); continue; }

            string[] subDirs;
            try { subDirs = Directory.GetDirectories(parent); }
            catch (Exception ex) { report.Errors.Add($"Cannot read {parent}: {ex.Message}"); continue; }

            foreach (var dir in subDirs)
            {
                cancellationToken.ThrowIfCancellationRequested();
                var folderName = Path.GetFileName(dir.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
                if (string.IsNullOrWhiteSpace(folderName) || folderName.StartsWith('.')) continue;

                var normDir = NormalizePath(dir);
                var libName = string.IsNullOrWhiteSpace(rule.NamePrefix) ? folderName : $"{rule.NamePrefix.Trim()} {folderName}";
                if (existingPaths.Contains(normDir) || existingNames.Contains(libName)) { report.SkippedCount++; continue; }

                try
                {
                    var collectionType = NormalizeCollectionType(rule.CollectionType);
                    var options = CreateLibraryOptions(dir);
                    await InvokeAddVirtualFolderAsync(libName, collectionType, new[] { dir }, options).ConfigureAwait(false);
                    existingNames.Add(libName);
                    existingPaths.Add(normDir);
                    report.CreatedLibraries.Add(libName);
                    _logger.LogInformation("ChillFlix created library '{LibraryName}' -> '{Path}'", libName, dir);
                }
                catch (Exception ex) { report.Errors.Add($"Failed creating '{libName}': {ex.Message}"); }
            }
        }
        return report;
    }

    public async Task<FolderDeleteReport> DeleteLibrariesAsync(IEnumerable<string> libraryNames, CancellationToken cancellationToken)
    {
        var report = new FolderDeleteReport();
        if (libraryNames == null) return report;

        foreach (var rawName in libraryNames.Where(n => !string.IsNullOrWhiteSpace(n)).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            cancellationToken.ThrowIfCancellationRequested();
            var name = rawName.Trim();
            try
            {
                await InvokeRemoveVirtualFolderAsync(name).ConfigureAwait(false);
                report.DeletedLibraries.Add(name);
            }
            catch (Exception ex) { report.Errors.Add($"Failed deleting '{name}': {ex.Message}"); }
        }
        return report;
    }
}