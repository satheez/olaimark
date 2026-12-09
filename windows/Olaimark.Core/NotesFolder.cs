using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

namespace Olaimark.Core;

public sealed record FileStamp(string Path, double Modified, double Created, long Size);

public abstract record WriteResult
{
    public sealed record Saved(FileStamp Info) : WriteResult;
    /// <summary>Asked to create a file, but something has that name.</summary>
    public sealed record Exists : WriteResult;
    /// <summary>Asked to change a file that is no longer there.</summary>
    public sealed record Missing : WriteResult;
    /// <summary>The file changed since it was last read.</summary>
    public sealed record Conflict(string Text, double Modified) : WriteResult;
}

/// <summary>
/// The folder notes are kept in. Paths are relative to it, with "/" between parts, as on the Mac.
/// Behaves like mac/Sources/OlaimarkCore/NotesFolder.swift.
/// </summary>
public sealed class NotesFolder
{
    public string Root { get; }
    readonly string? recovery;

    public static readonly HashSet<string> Extensions = new(StringComparer.OrdinalIgnoreCase) { "md", "markdown", "txt", Vault.FileExtension };
    const long Largest = 8_000_000;
    static readonly UTF8Encoding Strict = new(false, true);
    static readonly UTF8Encoding Plain = new(false);

    /// <summary><paramref name="recovery"/> holds a copy of each note for the moment it is being written.</summary>
    public NotesFolder(string root, string? recovery)
    {
        Root = System.IO.Path.TrimEndingDirectorySeparator(System.IO.Path.GetFullPath(root));
        this.recovery = recovery;
        if (!Directory.Exists(Root)) throw new NotesError($"The folder “{System.IO.Path.GetFileName(Root)}” isn’t there.");
        // Fails now, rather than at the first save, if the folder can't be read.
        Directory.EnumerateFileSystemEntries(Root).FirstOrDefault();
    }

    // ---- Paths

    static readonly char[] NotAllowed = ['\\', ':', '*', '?', '"', '<', '>', '|', '\0'];

    public string Path(string path)
    {
        if (path.Length == 0) return Root;
        var parts = path.Split('/');
        if (parts.Any(p => p.Length == 0 || p == "." || p == ".." || p.IndexOfAny(NotAllowed) >= 0 || p.Any(char.IsControl)))
            throw new NotesError("That isn’t a valid file name.");
        var full = System.IO.Path.GetFullPath(System.IO.Path.Combine(parts.Prepend(Root).ToArray()));
        if (!full.StartsWith(Root + System.IO.Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new NotesError("That isn’t a valid file name.");
        return full;
    }

    /// <summary>Whole milliseconds since 1970, as JavaScript counts time.</summary>
    static double Ms(DateTime utc) => Math.Round((utc - DateTime.UnixEpoch).TotalMilliseconds);
    static DateTime FromMs(double ms) => DateTime.UnixEpoch.AddMilliseconds(ms);

    static FileStamp Info(string path, string file)
    {
        var i = new FileInfo(file);
        return new FileStamp(path, Ms(i.LastWriteTimeUtc), Ms(i.CreationTimeUtc), i.Length);
    }

    static bool Present(string file) => File.Exists(file) || Directory.Exists(file);

    // ---- Reading

    public (List<FileStamp> Files, List<string> Folders) Scan()
    {
        var files = new List<FileStamp>();
        var folders = new List<string>();

        void Walk(string folder, string prefix, int depth)
        {
            foreach (var entry in new DirectoryInfo(folder).EnumerateFileSystemInfos())
            {
                var name = entry.Name.Normalize(NormalizationForm.FormC);
                if (name.StartsWith('.') || entry.Attributes.HasFlag(FileAttributes.Hidden) || entry.Attributes.HasFlag(FileAttributes.System)) continue;
                var path = prefix.Length == 0 ? name : prefix + "/" + name;
                try
                {
                    if (entry is DirectoryInfo d)
                    {
                        if (depth >= 24) continue;
                        folders.Add(path);
                        try { Walk(d.FullName, path, depth + 1); }
                        catch (Exception) when (!Directory.Exists(d.FullName)) { folders.Remove(path); }
                    }
                    else if (entry is FileInfo f && Extensions.Contains(f.Extension.TrimStart('.')))
                    {
                        files.Add(new FileStamp(path, Ms(f.LastWriteTimeUtc), Ms(f.CreationTimeUtc), f.Length));
                    }
                }
                // A file can vanish between listing and looking at it, and some folders can't be opened.
                catch (FileNotFoundException) { }
                catch (DirectoryNotFoundException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        Walk(Root, "", 0);
        return (files, folders);
    }

    static FileStream Open(string file, FileMode mode, FileAccess access) =>
        new(file, mode, access, FileShare.ReadWrite | FileShare.Delete, 4096, FileOptions.None);

    static byte[] ReadAll(string file)
    {
        using var s = Open(file, FileMode.Open, FileAccess.Read);
        using var m = new MemoryStream();
        s.CopyTo(m);
        return m.ToArray();
    }

    static string Decode(byte[] data)
    {
        var text = Strict.GetString(data);
        // Notepad can start a file with an invisible marker. It isn't part of the note.
        return text.StartsWith('﻿') ? text[1..] : text;
    }

    public (string Text, FileStamp Info) Read(string path)
    {
        var file = Path(path);
        if (!File.Exists(file)) throw new NotesError($"“{System.IO.Path.GetFileName(file)}” isn’t there any more.");
        if (new FileInfo(file).Length > Largest) throw new NotesError("It’s too large to be a note.");
        string text;
        try { text = Decode(ReadAll(file)); }
        catch (DecoderFallbackException) { throw new NotesError("It isn’t saved as Unicode (UTF-8) text."); }
        return (text, Info(path, file));
    }

    // ---- Writing

    /// <summary>
    /// <paramref name="expected"/> is when the file was last changed, as far as the caller knows. Null creates a new file.
    /// <paramref name="created"/> and <paramref name="modified"/> set a new file's dates, for notes brought in from elsewhere.
    /// </summary>
    public WriteResult Write(string path, string text, double? expected, double? created = null, double? modified = null)
    {
        var file = Path(path);
        var data = Plain.GetBytes(text);

        if (expected is null)
        {
            if (Present(file)) return new WriteResult.Exists();
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(file)!);
            try
            {
                using var s = Open(file, FileMode.CreateNew, FileAccess.Write);
                s.Write(data);
                s.Flush(true);
            }
            catch (IOException) when (File.Exists(file)) { return new WriteResult.Exists(); }
            try
            {
                if (created is double c) File.SetCreationTimeUtc(file, FromMs(c));
                if (modified is double m) File.SetLastWriteTimeUtc(file, FromMs(m));
            }
            catch (IOException) { }
            return new WriteResult.Saved(Info(path, file));
        }

        if (!File.Exists(file)) return new WriteResult.Missing();
        var now = Info(path, file);
        if (now.Modified != expected)
        {
            string other;
            try { other = Decode(ReadAll(file)); } catch (DecoderFallbackException) { other = ""; }
            return new WriteResult.Conflict(other, now.Modified);
        }
        var copy = KeepCopy(path, text);
        // Writes into the existing file instead of swapping in a new one, so sync services see
        // an edit to the same file and keep its history and sharing.
        using (var s = Open(file, FileMode.Open, FileAccess.Write))
        {
            s.Write(data);
            s.SetLength(data.Length);
            s.Flush(true);
        }
        if (copy is not null) TryDelete(copy);
        return new WriteResult.Saved(Info(path, file));
    }

    static void TryDelete(string file)
    {
        try { File.Delete(file); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    // ---- Recovery

    sealed record Copy(string Root, string Path, string Text);

    string? KeepCopy(string path, string text)
    {
        if (recovery is null) return null;
        Directory.CreateDirectory(recovery);
        var file = System.IO.Path.Combine(recovery, Guid.NewGuid().ToString("N") + ".json");
        File.WriteAllText(file, JsonSerializer.Serialize(new Copy(Root, path, text)), Plain);
        return file;
    }

    /// <summary>Notes whose writing was cut short, by a crash or a power cut, come back as separate files.</summary>
    public void Recover()
    {
        if (recovery is null || !Directory.Exists(recovery)) return;
        foreach (var file in Directory.EnumerateFiles(recovery, "*.json"))
        {
            Copy? copy;
            try { copy = JsonSerializer.Deserialize<Copy>(File.ReadAllText(file)); } catch (Exception) { continue; }
            if (copy is null || !string.Equals(copy.Root, Root, StringComparison.OrdinalIgnoreCase)) continue;
            try
            {
                if (Read(copy.Path).Text == copy.Text) { TryDelete(file); continue; }
            }
            catch (Exception) { }
            var ext = System.IO.Path.GetExtension(copy.Path).TrimStart('.');
            if (ext.Length == 0) ext = "md";
            var stem = copy.Path[..^(System.IO.Path.GetExtension(copy.Path).Length)];
            for (var n = 1; n <= 50; n++)
            {
                var path = $"{stem} (recovered{(n == 1 ? "" : " " + n)}).{ext}";
                WriteResult r;
                try { r = Write(path, copy.Text, null); } catch (Exception) { break; }
                if (r is WriteResult.Saved) { TryDelete(file); break; }
            }
        }
    }

    // ---- Moving and removing

    /// <summary>Returns false when something already has the new name.</summary>
    public bool Move(string from, string to)
    {
        if (from.Length == 0 || to.Length == 0) throw new NotesError("That isn’t a valid file name.");
        var a = Path(from);
        var b = Path(to);
        if (!Present(a)) throw new NotesError($"“{System.IO.Path.GetFileName(a)}” isn’t there any more.");
        var folder = Directory.Exists(a);
        void Shift(string x, string y)
        {
            if (folder) Directory.Move(x, y); else File.Move(x, y);
        }
        if (string.Equals(from.Normalize(NormalizationForm.FormC), to.Normalize(NormalizationForm.FormC), StringComparison.OrdinalIgnoreCase))
        {
            // Only upper and lower case differ, which Windows treats as the same name. Go through a
            // temporary name, which works for files and folders alike.
            if (a == b) return true;
            var step = a + ".olaimark-" + Guid.NewGuid().ToString("N")[..8];
            Shift(a, step);
            Shift(step, b);
            return true;
        }
        if (Present(b)) return false;
        Directory.CreateDirectory(System.IO.Path.GetDirectoryName(b)!);
        Shift(a, b);
        return true;
    }

    public void MakeFolder(string path) => Directory.CreateDirectory(Path(path));

    /// <summary>
    /// Deletes a file outright, without the Recycle Bin. Used for the readable original once a locked
    /// copy has been checked. Returns false, and deletes nothing, if the file has changed.
    /// </summary>
    public bool Remove(string path, double expected)
    {
        var file = Path(path);
        if (path.Length == 0 || !Extensions.Contains(System.IO.Path.GetExtension(file).TrimStart('.'))) throw new NotesError("That isn’t a note.");
        if (!File.Exists(file) || Info(path, file).Modified != expected) return false;
        File.Delete(file);
        return true;
    }

    /// <summary>
    /// Moves a file or folder to the Recycle Bin. If Windows can't (some cloud folders have no
    /// Recycle Bin), it asks the person before deleting for good. Windows doesn't say where a
    /// recycled file went, so this can't be undone from Olaimark.
    /// </summary>
    public void Recycle(string path, IntPtr window)
    {
        if (path.Length == 0) throw new NotesError("The notes folder itself can’t be removed here.");
        var file = Path(path);
        if (!Present(file)) throw new NotesError($"“{System.IO.Path.GetFileName(file)}” isn’t there any more.");
        var op = new ShellFileOp
        {
            Window = window,
            Function = 3, // delete
            From = file + "\0\0",
            // Recycle, don't ask "are you sure", but do warn when it would delete for good.
            Flags = 0x0040 | 0x0010 | 0x4000 | 0x0004,
        };
        var result = SHFileOperation(ref op);
        if (result != 0 || op.Aborted || Present(file)) throw new NotesError("It wasn’t deleted.");
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct ShellFileOp
    {
        public IntPtr Window;
        public uint Function;
        public string From;
        public string? To;
        public ushort Flags;
        [MarshalAs(UnmanagedType.Bool)] public bool Aborted;
        public IntPtr NameMappings;
        public string? ProgressTitle;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHFileOperation(ref ShellFileOp op);

    // ---- Describing

    /// <summary>The service that syncs a folder, judged by where it is. Empty for an ordinary folder.</summary>
    public static string Service(string path, IDictionary<string, string?>? env = null)
    {
        string? Var(string name) => env is null ? Environment.GetEnvironmentVariable(name) : env.TryGetValue(name, out var v) ? v : null;
        var p = path.Replace('\\', '/').TrimEnd('/') + "/";
        bool Under(string? folder) => !string.IsNullOrEmpty(folder) && p.StartsWith(folder.Replace('\\', '/').TrimEnd('/') + "/", StringComparison.OrdinalIgnoreCase);
        bool Has(string part) => p.Contains(part, StringComparison.OrdinalIgnoreCase);

        if (Under(Var("OneDrive")) || Under(Var("OneDriveConsumer")) || Under(Var("OneDriveCommercial")) || Has("/OneDrive/") || Has("/OneDrive - ")) return "OneDrive";
        if (Has("/My Drive/") || Has("/Google Drive/") || Has("/Shared drives/")) return "Google Drive";
        if (Has("/iCloudDrive/") || Has("/iCloud Drive/")) return "iCloud Drive";
        if (Has("/Dropbox/") || Has("/Dropbox (")) return "Dropbox";
        if (Has("/Box/")) return "Box";
        if (Has("/pCloud Drive/")) return "pCloud Drive";
        return "";
    }
}
