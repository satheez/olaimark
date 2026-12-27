using System.Diagnostics;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Web.WebView2.Core;
using Olaimark.Core;

namespace Olaimark;

/// <summary>
/// Answers the interface. Each message is a name and some JSON, and gets JSON back. The same
/// names as the Mac app (mac/Sources/Olaimark/Bridge.swift) and web/dev/memory-host.js.
/// </summary>
sealed class Bridge(MainForm form)
{
    NotesFolder? folder;
    FolderWatcher? watcher;
    readonly Vault vault = new();
    readonly Spelling spelling = new();
    TaskCompletionSource<bool>? flushed;
    static readonly object Nothing = new { };

    sealed class Args(JsonObject values)
    {
        public string Text(string key) =>
            values[key] is JsonValue v && v.TryGetValue<string>(out var s) ? s : throw new NotesError($"Something is missing: {key}.");
        public string? Maybe(string key) => values[key] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
        public double? Number(string key) => values[key] is JsonValue v && v.TryGetValue<double>(out var d) ? d : null;
        public bool Flag(string key) => values[key] is JsonValue v && v.TryGetValue<bool>(out var b) && b;
        public List<string> Strings(string key) =>
            values[key] is JsonArray a ? a.Select(x => x is JsonValue v && v.TryGetValue<string>(out var s) ? s : "").ToList() : [];
        public JsonNode? Raw(string key) => values[key];
    }

    public async void Receive(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(MainForm.Origin + "/", StringComparison.Ordinal)) return;
        JsonObject? message;
        try { message = JsonNode.Parse(e.WebMessageAsJson) as JsonObject; } catch (JsonException) { return; }
        if (message is null) return;
        var name = message["name"] is JsonValue n && n.TryGetValue<string>(out var s) ? s : "";
        var raw = message["args"] is JsonValue a && a.TryGetValue<string>(out var t) ? t : "{}";
        JsonObject values;
        try { values = JsonNode.Parse(raw) as JsonObject ?? new JsonObject(); } catch (JsonException) { values = new JsonObject(); }

        // Not a request: the answer to "save everything before quitting".
        if (name == "flushed") { flushed?.TrySetResult(new Args(values).Flag("saved")); return; }

        var reply = new JsonObject { ["id"] = message["id"]?.DeepClone() };
        try
        {
            var answer = await Handle(name, new Args(values));
            reply["value"] = JsonSerializer.SerializeToNode(answer, answer?.GetType() ?? typeof(object));
        }
        catch (Exception ex)
        {
            reply["error"] = ex is NotesError or IOException or UnauthorizedAccessException ? ex.Message : $"Something went wrong: {ex.Message}";
        }
        form.Web.CoreWebView2?.PostWebMessageAsJson(reply.ToJsonString());
    }

    /// <summary>Ask the interface to save everything. False if it couldn't, or took too long.</summary>
    public async Task<bool> Flush(TimeSpan limit)
    {
        var core = form.Web.CoreWebView2;
        if (core is null) return true;
        flushed = new TaskCompletionSource<bool>();
        await core.ExecuteScriptAsync(
            "(async () => { let saved = true; try { saved = window.olaimark ? await window.olaimark.flush() : true; } catch { saved = false; } " +
            "chrome.webview.postMessage({ id: 0, name: 'flushed', args: JSON.stringify({ saved: !!saved }) }); })()");
        var done = await Task.WhenAny(flushed.Task, Task.Delay(limit));
        return done == flushed.Task && flushed.Task.Result;
    }

    NotesFolder Folder => folder ?? throw new NotesError("No folder is open.");

    /// <summary>Runs file work away from the window. A cloud folder can take a while to answer.</summary>
    // ---- Pictures in notes
    // Notes show pictures from anywhere in the notes folder. New ones are kept in .attachments,
    // which isn't listed as a folder. An encrypted note's pictures are encrypted text files instead.

    static readonly HashSet<string> PictureTypes = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".heic", ".avif"];

    static object ReadPicture(NotesFolder f, string path)
    {
        var file = f.Path(path);
        if (!PictureTypes.Contains(Path.GetExtension(file).ToLowerInvariant())) throw new NotesError("Only pictures can be read this way.");
        var info = new FileInfo(file);
        if (!info.Exists) throw new NotesError("That picture isn’t there.");
        if (info.Length > 25_000_000) throw new NotesError("That picture is too big to show.");
        return new { data = Convert.ToBase64String(File.ReadAllBytes(file)) };
    }

    static object WritePicture(NotesFolder f, string path, string data)
    {
        if (!path.StartsWith(".attachments/", StringComparison.Ordinal)) throw new NotesError("New pictures go in .attachments.");
        var file = f.Path(path);
        if (!PictureTypes.Contains(Path.GetExtension(file).ToLowerInvariant())) throw new NotesError("That isn’t a picture.");
        byte[] bytes;
        try { bytes = Convert.FromBase64String(data); }
        catch (FormatException) { throw new NotesError("That isn’t a picture."); }
        if (File.Exists(file)) return new { exists = true };
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        using (var s = new FileStream(file, FileMode.CreateNew, FileAccess.Write)) s.Write(bytes);
        return new { saved = true };
    }

    Task<object> OnDisk(Func<NotesFolder, object> work)
    {
        var f = Folder;
        return Task.Run(() => work(f));
    }

    async Task<object> Handle(string name, Args args)
    {
        switch (name)
        {
            // The app
            case "info": return Info();
            case "saveSettings":
                Storage.WriteAtomically(Storage.Settings, (args.Raw("values") ?? new JsonObject()).ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
                return Nothing;
            case "window":
                if (args.Text("do") == "ready") form.Appear();
                return Nothing;
            case "theme": form.SetTheme(args.Text("theme")); return Nothing;
            case "edit": form.Edit(args.Text("do")); return Nothing;
            case "copy": Clipboard.SetText(args.Text("text")); return Nothing;
            case "openUrl": OpenLink(args.Text("url")); return Nothing;

            // The folder
            case "pickFolder": return PickFolder(args.Text("from"));
            case "openRoot": return await OpenRoot(args.Text("path"));
            case "reveal": Reveal(Folder.Path(args.Text("path"))); return Nothing;
            case "scan":
                return await OnDisk(f =>
                {
                    var s = f.Scan();
                    return new { folders = s.Folders, files = s.Files.Select(x => new { path = x.Path, mtime = x.Modified, ctime = x.Created, size = x.Size }) };
                });
            case "read":
            {
                var path = args.Text("path");
                return await OnDisk(f =>
                {
                    var r = f.Read(path);
                    return new { text = r.Text, mtime = r.Info.Modified, size = r.Info.Size };
                });
            }
            case "readFile":
            {
                var path = args.Text("path");
                return await OnDisk(f => ReadPicture(f, path));
            }
            case "writeFile":
            {
                var path = args.Text("path");
                var data = args.Text("data");
                return await OnDisk(f => WritePicture(f, path, data));
            }
            case "write":
            {
                var path = args.Text("path");
                var text = args.Text("text");
                var expected = args.Number("mtime");
                var created = args.Number("created");
                var modified = args.Number("modified");
                return await OnDisk(f => f.Write(path, text, expected, created, modified) switch
                {
                    WriteResult.Saved s => new { mtime = s.Info.Modified, ctime = s.Info.Created, size = s.Info.Size },
                    WriteResult.Exists => new { exists = true },
                    WriteResult.Missing => new { missing = true },
                    WriteResult.Conflict c => (object)new { conflict = true, text = c.Text, mtime = c.Modified },
                    _ => throw new NotesError("It couldn’t be saved."),
                });
            }
            case "remove":
            {
                var path = args.Text("path");
                var expected = args.Number("mtime") ?? throw new NotesError("Something is missing: mtime.");
                return await OnDisk(f => new { changed = !f.Remove(path, expected) });
            }
            case "pickBackup": return await PickBackup();
            case "saveFile": return await SaveFile(args.Text("name"), args.Text("data"));
            case "move":
            {
                var from = args.Text("from");
                var to = args.Text("to");
                return await OnDisk(f => new { exists = !f.Move(from, to) });
            }
            case "mkdir":
            {
                var path = args.Text("path");
                return await OnDisk(f => { f.MakeFolder(path); return Nothing; });
            }
            case "trash":
                // On the window's own thread, so that Windows can ask before deleting for good.
                Folder.Recycle(args.Text("path"), form.Handle);
                // Windows doesn't say where it went, so there is nothing to undo with.
                return new { trashed = "" };
            case "untrash": throw new NotesError("It isn’t in the Recycle Bin any more.");

            // Locking
            case "keyNew": return new { key = Vault.NewKey() };
            case "keyId": return new { id = Vault.Identifier(args.Text("key")) };
            case "keyHold": return new { id = vault.Hold(args.Text("key"), args.Flag("current")) };
            case "keyForget": vault.Forget(); return Nothing;
            case "keyLoad":
            {
                var current = args.Maybe("current");
                var found = await Task.Run(() => SavedKeys.App.Names().ToDictionary(n => n, n => SavedKeys.App.Read(n)));
                foreach (var (id, key) in found) if (key is not null) vault.Hold(key, id == current);
                return new { held = found.Where(x => x.Value is not null).Select(x => x.Key).ToList() };
            }
            case "keyKeep":
            {
                var held = vault.Held;
                if (held.Count == 0) throw new NotesError("Olaimark is locked. Enter your key first.");
                await Task.Run(() => { foreach (var (id, key) in held) SavedKeys.App.Save(key, id); });
                return Nothing;
            }
            case "keyDrop":
            {
                var kept = args.Maybe("except");
                await Task.Run(() => SavedKeys.App.Clear(kept));
                return Nothing;
            }
            case "seal":
            {
                var text = args.Text("text");
                var sealedText = await Task.Run(() => vault.Seal(text));
                return new { text = sealedText, id = vault.Current ?? "" };
            }
            case "unseal":
            {
                var file = args.Text("text");
                var id = Vault.IdentifierOfFile(file) ?? throw new NotesError("This locked note is damaged.");
                var text = await Task.Run(() => vault.Open(file));
                return text is null ? new { id, shut = true } : (object)new { id, text };
            }
            case "copySecret": form.CopySecret(args.Text("text")); return Nothing;

            // Spelling
            case "spellCheck": return spelling.Check(args.Strings("words"), args.Text("lang"));
            case "spellSuggest": return spelling.Suggest(args.Text("word"), args.Text("lang"));
            case "dictRead": return await Task.Run(() => TamilDictionary.Read());
            case "dictInstall": await TamilDictionary.Install(); return Nothing;
            case "dictPick": return PickDictionary();
            case "dictRemove": TamilDictionary.Remove(); return Nothing;

            default: throw new NotesError($"Unknown request: {name}.");
        }
    }

    // ---- The app

    object Info()
    {
        var v = typeof(Bridge).Assembly.GetName().Version;
        var info = new JsonObject
        {
            ["version"] = v is null ? "1.0" : $"{v.Major}.{v.Minor}.{v.Build}",
            ["platform"] = "windows",
            ["languages"] = new JsonArray(spelling.Languages().Select(l => (JsonNode?)JsonValue.Create(l)).ToArray()),
            ["defaultRoot"] = Storage.UsualFolder,
        };
        try
        {
            if (File.Exists(Storage.Settings) && JsonNode.Parse(File.ReadAllText(Storage.Settings)) is JsonObject saved) info["settings"] = saved;
        }
        catch (Exception) { }
        return info;
    }

    public static void OpenLink(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https" or "mailto"))
            throw new NotesError("That link can’t be opened.");
        Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true });
    }

    // ---- The folder

    /// Export: the interface makes the file (a note, or a zip of many), and this asks where it goes.
    async Task<object> SaveFile(string name, string data)
    {
        byte[] bytes;
        try { bytes = Convert.FromBase64String(data); }
        catch (FormatException) { throw new NotesError("The export couldn’t be prepared."); }
        var ext = Path.GetExtension(name).TrimStart('.').ToLowerInvariant();
        using var dialog = new SaveFileDialog
        {
            Title = "Export",
            FileName = name,
            DefaultExt = ext,
            AddExtension = true,
            OverwritePrompt = true,
            Filter = ext switch
            {
                "zip" => "Zip archive (*.zip)|*.zip",
                "txt" => "Text file (*.txt)|*.txt",
                _ => "Markdown (*.md)|*.md",
            },
            InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
        };
        if (dialog.ShowDialog(form) != DialogResult.OK) return new { path = (string?)null };
        var path = dialog.FileName;
        await Task.Run(() => File.WriteAllBytes(path, bytes));
        return new { path = (string?)path };
    }

    object PickFolder(string current)
    {
        using var dialog = new FolderBrowserDialog
        {
            Description = "Choose where your notes are kept. To sync them, pick or make a folder inside iCloud Drive, Google Drive, Dropbox or OneDrive.",
            UseDescriptionForTitle = true,
            ShowNewFolderButton = true,
        };
        var parent = current.Length > 0 ? Path.GetDirectoryName(current) : null;
        if (parent is not null && Directory.Exists(parent)) dialog.InitialDirectory = parent;
        return dialog.ShowDialog(form) == DialogResult.OK ? new { path = (string?)dialog.SelectedPath } : new { path = (string?)null };
    }

    async Task<object> OpenRoot(string path)
    {
        var next = await Task.Run(() =>
        {
            if (string.Equals(Path.GetFullPath(path), Storage.UsualFolder, StringComparison.OrdinalIgnoreCase)) Directory.CreateDirectory(path);
            var f = new NotesFolder(path, Storage.Recovery);
            f.Recover();
            return f;
        });
        folder = next;
        watcher?.Dispose();
        watcher = new FolderWatcher(next.Root, form, () => form.Tell("changed()"));
        var name = Path.GetFileName(next.Root);
        return new
        {
            path = next.Root,
            shown = next.Root,
            name = name.Length > 0 ? name : next.Root,
            service = NotesFolder.Service(next.Root),
        };
    }

    static void Reveal(string target)
    {
        Process.Start(new ProcessStartInfo("explorer.exe", File.Exists(target) ? $"/select,\"{target}\"" : $"\"{target}\""));
    }

    /// <summary>The text of a Standard Notes backup: the file itself, or the .zip it comes in.</summary>
    async Task<object> PickBackup()
    {
        using var dialog = new OpenFileDialog
        {
            Title = "Choose a decrypted Standard Notes backup: the .zip, or the “Backup and Import File” inside it",
            Filter = "Standard Notes backup (*.zip; *.txt)|*.zip;*.txt|All files (*.*)|*.*",
        };
        if (dialog.ShowDialog(form) != DialogResult.OK) return new { text = (string?)null };
        var file = dialog.FileName;
        var text = await Task.Run(() =>
        {
            if (!Path.GetExtension(file).Equals(".zip", StringComparison.OrdinalIgnoreCase)) return File.ReadAllText(file, Encoding.UTF8);
            // Straight to memory, so no readable copy is left on the disk.
            using var zip = ZipFile.OpenRead(file);
            var entry = zip.Entries.FirstOrDefault(x => x.Name.Contains("Backup and Import File", StringComparison.OrdinalIgnoreCase))
                ?? throw new NotesError("There’s no Standard Notes backup in that .zip.");
            using var reader = new StreamReader(entry.Open(), Encoding.UTF8);
            return reader.ReadToEnd();
        });
        return new { text, name = Path.GetFileName(file) };
    }

    object PickDictionary()
    {
        using var dialog = new OpenFileDialog { Title = "Choose a Tamil .dic file. Its .aff file has to be in the same folder.", Filter = "Hunspell dictionary (*.dic)|*.dic" };
        if (dialog.ShowDialog(form) != DialogResult.OK) return new { picked = false };
        TamilDictionary.Adopt(dialog.FileName);
        return new { picked = true };
    }
}
