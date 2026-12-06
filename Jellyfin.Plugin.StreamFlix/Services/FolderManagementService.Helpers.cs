using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using Jellyfin.Plugin.StreamFlix.Configuration;

namespace Jellyfin.Plugin.StreamFlix.Services;

public sealed partial class FolderManagementService
{
    public List<ManagedLibraryDto> GetVirtualLibraries(PluginConfiguration config)
    {
        var watchedParents = (config.WatchedFolders ?? new List<WatchedFolderRule>())
            .Where(r => !string.IsNullOrWhiteSpace(r.ParentPath)).Select(r => NormalizePath(r.ParentPath)).ToList();

        var folders = _libraryManager.GetVirtualFolders() ?? new List<MediaBrowser.Model.Entities.VirtualFolderInfo>();
        return folders.Select(f =>
        {
            var locs = f.Locations ?? Array.Empty<string>();
            var isManaged = locs.Any(loc => watchedParents.Any(wp => NormalizePath(loc).StartsWith(wp + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)));
            return new ManagedLibraryDto { Name = f.Name ?? string.Empty, CollectionType = f.CollectionType?.ToString() ?? "mixed", Locations = locs, IsSubfolderManaged = isManaged };
        }).OrderByDescending(x => x.IsSubfolderManaged).ThenBy(x => x.Name, StringComparer.OrdinalIgnoreCase).ToList();
    }

    private static string? NormalizeCollectionType(string? raw) => (raw ?? string.Empty).Trim().ToLowerInvariant() switch
    {
        "movies" => "movies", "tvshows" => "tvshows", "homevideos" => "homevideos", "music" => "music", "books" => "books", _ => null
    };

    private static string NormalizePath(string path) => path.Trim().TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);

    private static object? CreateLibraryOptions(string path)
    {
        var optType = AppDomain.CurrentDomain.GetAssemblies()
            .Select(a => a.GetType("MediaBrowser.Model.Configuration.LibraryOptions", false) ?? a.GetType("MediaBrowser.Model.Options.LibraryOptions", false))
            .FirstOrDefault(t => t != null);
        if (optType == null) return null;

        var instance = Activator.CreateInstance(optType);
        var pathInfosProp = optType.GetProperty("PathInfos");
        if (instance != null && pathInfosProp != null)
        {
            var mpiType = AppDomain.CurrentDomain.GetAssemblies()
                .Select(a => a.GetType("MediaBrowser.Model.Configuration.MediaPathInfo", false) ?? a.GetType("MediaBrowser.Model.Entities.MediaPathInfo", false))
                .FirstOrDefault(t => t != null);
            if (mpiType != null)
            {
                var pathInfo = Activator.CreateInstance(mpiType, path) ?? Activator.CreateInstance(mpiType);
                var pathProp = mpiType.GetProperty("Path");
                if (pathInfo != null && pathProp != null && pathProp.CanWrite) pathProp.SetValue(pathInfo, path);
                var arr = Array.CreateInstance(mpiType, 1);
                arr.SetValue(pathInfo, 0);
                pathInfosProp.SetValue(instance, arr);
            }
        }
        return instance;
    }

    private async Task InvokeAddVirtualFolderAsync(string name, string? collectionType, string[] paths, object? options)
    {
        var method = _libraryManager.GetType().GetMethods(BindingFlags.Public | BindingFlags.Instance)
            .Where(m => m.Name == "AddVirtualFolder").OrderByDescending(m => m.GetParameters().Length).First();
        var parameters = method.GetParameters();
        var args = new object?[parameters.Length];
        for (int i = 0; i < parameters.Length; i++)
        {
            var p = parameters[i];
            if (i == 0) args[i] = name;
            else if (p.ParameterType == typeof(string)) args[i] = collectionType;
            else if (p.ParameterType.Name.Contains("CollectionType", StringComparison.OrdinalIgnoreCase))
            {
                var enumType = Nullable.GetUnderlyingType(p.ParameterType) ?? p.ParameterType;
                args[i] = (collectionType != null && Enum.TryParse(enumType, collectionType, true, out var val)) ? val : null;
            }
            else if (p.ParameterType == typeof(string[])) args[i] = paths;
            else if (p.ParameterType.Name == "LibraryOptions") args[i] = options;
            else if (p.ParameterType == typeof(bool)) args[i] = true;
            else args[i] = p.HasDefaultValue ? p.DefaultValue : null;
        }
        if (method.Invoke(_libraryManager, args) is Task task) await task.ConfigureAwait(false);
    }

    private async Task InvokeRemoveVirtualFolderAsync(string name)
    {
        var method = _libraryManager.GetType().GetMethods(BindingFlags.Public | BindingFlags.Instance)
            .Where(m => m.Name == "RemoveVirtualFolder").OrderByDescending(m => m.GetParameters().Length).First();
        var parameters = method.GetParameters();
        var args = new object?[parameters.Length];
        for (int i = 0; i < parameters.Length; i++)
        {
            var p = parameters[i];
            if (i == 0) args[i] = name;
            else if (p.ParameterType == typeof(bool)) args[i] = true;
            else args[i] = p.HasDefaultValue ? p.DefaultValue : null;
        }
        if (method.Invoke(_libraryManager, args) is Task task) await task.ConfigureAwait(false);
    }
}

public sealed class FolderSyncReport { public List<string> CreatedLibraries { get; } = new(); public int SkippedCount { get; set; } public List<string> Errors { get; } = new(); }
public sealed class FolderDeleteReport { public List<string> DeletedLibraries { get; } = new(); public List<string> Errors { get; } = new(); }
public sealed class ManagedLibraryDto { public string Name { get; set; } = string.Empty; public string CollectionType { get; set; } = "mixed"; public string[] Locations { get; set; } = Array.Empty<string>(); public bool IsSubfolderManaged { get; set; } }