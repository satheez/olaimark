namespace Olaimark;

/// <summary>Says when anything inside a folder changes, a moment after the changes stop.</summary>
sealed class FolderWatcher : IDisposable
{
    readonly FileSystemWatcher? watcher;
    readonly System.Windows.Forms.Timer quiet = new() { Interval = 800 };
    readonly Control owner;

    public FolderWatcher(string path, Control owner, Action onChange)
    {
        this.owner = owner;
        quiet.Tick += (_, _) => { quiet.Stop(); onChange(); };
        try
        {
            watcher = new FileSystemWatcher(path)
            {
                IncludeSubdirectories = true,
                NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite | NotifyFilters.Size,
                InternalBufferSize = 64 * 1024,
            };
            watcher.Changed += (_, _) => Kick();
            watcher.Created += (_, _) => Kick();
            watcher.Deleted += (_, _) => Kick();
            watcher.Renamed += (_, _) => Kick();
            watcher.Error += (_, _) => Kick();
            watcher.EnableRaisingEvents = true;
        }
        // Some cloud drives can't be watched. Olaimark then looks again whenever its window is used.
        catch (Exception) { watcher = null; }
    }

    void Kick()
    {
        if (owner.IsDisposed || !owner.IsHandleCreated) return;
        owner.BeginInvoke(() => { quiet.Stop(); quiet.Start(); });
    }

    public void Dispose()
    {
        watcher?.Dispose();
        quiet.Dispose();
    }
}
