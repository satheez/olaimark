// Runs before every build of the app. Uses a temporary folder and a test entry in Credential Manager only.
// The same checks as mac/Sources/OlaimarkCheck/main.swift.
using Olaimark.Core;

Console.OutputEncoding = System.Text.Encoding.UTF8;
var failures = 0;
void Check(string name, Func<bool> test)
{
    var ok = false;
    var why = "";
    try { ok = test(); } catch (Exception e) { why = $" ({e.Message})"; }
    Console.WriteLine(ok ? $"  ✓ {name}" : $"  ✗ {name}{why}");
    if (!ok) failures++;
}
bool Fails(Action work)
{
    try { work(); } catch (Exception) { return true; }
    return false;
}

// Made by scripts/open-locked-note.mjs, a separate implementation of the same format.
const string sampleKey = "0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXQ4";
const string sampleFile = "OLAIMARK-LOCKED-1 30d3991bd8c6603a 000102030405060708090a0b0c0d0e0f\nEBESExQVFhcYGRob7ep52poK9VVsUpdZudu/p68AxrmMoYZmZqGjeMW8Fk46D80n3hUWvC+gDWJqtrVBBLFZgYG8btvfz7BgxrxvlJzUdXmSDVqzPtT9VAbwqC4GPg==\n";
const string sampleText = "{\"title\":\"சோதனை\",\"text\":\"வணக்கம் hello\\n\"}";

Check("opens a note locked by the Mac app and the other implementation", () =>
{
    var v = new Vault();
    var id = v.Hold(sampleKey, true);
    return id == "30d3991bd8c6603a" && Vault.IdentifierOfFile(sampleFile) == id && v.Open(sampleFile) == sampleText;
});
Check("what it locks, it opens, and no two files are alike", () =>
{
    var v = new Vault();
    v.Hold(Vault.NewKey(), true);
    var text = string.Concat(Enumerable.Repeat("தமிழ் and English. ", 4000));
    var a = v.Seal(text);
    var b = v.Seal(text);
    return a != b && !a.Contains("English") && v.Open(a) == text && v.Open(b) == text;
});
Check("another key can’t open it", () =>
{
    var v = new Vault();
    v.Hold(Vault.NewKey(), true);
    var file = v.Seal("secret");
    var w = new Vault();
    w.Hold(Vault.NewKey(), true);
    var forged = file.Replace(v.Current!, w.Current!);
    return w.Open(file) is null && Fails(() => w.Open(forged));
});
Check("a changed file is refused", () =>
{
    var v = new Vault();
    v.Hold(sampleKey, true);
    return Fails(() => v.Open(sampleFile.Replace("EBES", "EBET"))) && Fails(() => v.Open(sampleFile.Replace("0e0f", "0e0e"))) && Fails(() => v.Open("hello"));
});
Check("forgetting the key locks everything", () =>
{
    var v = new Vault();
    v.Hold(sampleKey, true);
    v.Forget();
    return v.Open(sampleFile) is null && Fails(() => v.Seal("x"));
});
Check("keys are strong, all different, and typing mistakes are caught", () =>
{
    var keys = Enumerable.Range(0, 200).Select(_ => Vault.NewKey()).ToList();
    var k = keys[0];
    var typo = k[..5] + (k[5] == '7' ? '8' : '7') + k[6..];
    return keys.Distinct().Count() == 200 && keys.All(x => x.Length == 39 && Vault.Canonical(x).Length == 32)
        && Vault.Canonical(k.ToLowerInvariant().Replace("-", " ")) == Vault.Canonical(k)
        && Fails(() => Vault.Canonical(typo)) && Fails(() => Vault.Canonical(k[..^1]));
});
Check("keeps a key in Credential Manager, and takes it out again", () =>
{
    var keys = new SavedKeys("Olaimark check " + Guid.NewGuid().ToString("N"));
    try
    {
        try { keys.Save("probe", "probe"); keys.Remove("probe"); }
        // A build machine running without a signed-in person has no Credential Manager.
        catch (NotesError e) when (e.Message.Contains("logon session", StringComparison.OrdinalIgnoreCase))
        {
            Console.WriteLine("    (no Credential Manager on this build machine, so this check is skipped)");
            return true;
        }
        if (keys.Names().Count != 0 || keys.Read("a") is not null) return false;
        keys.Save("one", "a");
        keys.Save("two", "b");
        keys.Save("three", "a");
        if (keys.Read("a") != "three" || keys.Read("b") != "two" || !keys.Names().Order().SequenceEqual(["a", "b"])) return false;
        keys.Clear("a");
        if (!keys.Names().SequenceEqual(["a"])) return false;
        keys.Clear();
        return keys.Names().Count == 0 && keys.Read("a") is null;
    }
    finally { try { keys.Clear(); } catch (Exception) { } }
});
Check("knows which service syncs a folder", () =>
{
    var env = new Dictionary<string, string?> { ["OneDrive"] = @"C:\Users\me\OneDrive" };
    string S(string p) => NotesFolder.Service(p, env);
    return S(@"C:\Users\me\OneDrive\Notes") == "OneDrive" && S(@"C:\Users\me\OneDrive - Acme\Notes") == "OneDrive"
        && S(@"G:\My Drive\Notes") == "Google Drive" && S(@"C:\Users\me\iCloudDrive\Notes") == "iCloud Drive"
        && S(@"C:\Users\me\Dropbox\Notes") == "Dropbox" && S(@"C:\Users\me\Documents\Notes") == "";
});

var baseDir = Path.Combine(Path.GetTempPath(), "olaimark-check-" + Guid.NewGuid().ToString("N"));
var rootDir = Path.Combine(baseDir, "Notes");
var copies = Path.Combine(baseDir, "Recovery");
Directory.CreateDirectory(rootDir);
try
{
    var f = new NotesFolder(rootDir, copies);
    Check("creates, reads and changes a note", () =>
    {
        if (f.Write("Ideas/தமிழ் note.md", "first", null) is not WriteResult.Saved s) return false;
        var r = f.Read("Ideas/தமிழ் note.md");
        if (r.Text != "first") return false;
        if (f.Write("Ideas/தமிழ் note.md", "second, longer", s.Info.Modified) is not WriteResult.Saved) return false;
        if (f.Read("Ideas/தமிழ் note.md").Text != "second, longer") return false;
        var scan = f.Scan();
        return scan.Folders.SequenceEqual(["Ideas"]) && scan.Files.Count == 1 && scan.Files[0].Path == "Ideas/தமிழ் note.md";
    });
    Check("never overwrites a note that changed", () =>
    {
        var s = (WriteResult.Saved)f.Write("a.md", "mine", null);
        Thread.Sleep(30);
        File.WriteAllText(Path.Combine(rootDir, "a.md"), "theirs");
        File.SetLastWriteTimeUtc(Path.Combine(rootDir, "a.md"), DateTime.UtcNow.AddSeconds(5));
        return f.Write("a.md", "mine again", s.Info.Modified) is WriteResult.Conflict c && c.Text == "theirs"
            && f.Read("a.md").Text == "theirs" && f.Write("a.md", "new", null) is WriteResult.Exists
            && f.Write("gone.md", "x", 1) is WriteResult.Missing;
    });
    Check("keeps the dates of imported notes", () =>
    {
        var created = 1_600_000_000_000d;
        var modified = 1_650_000_000_000d;
        return f.Write("old.md", "from before", null, created, modified) is WriteResult.Saved s && s.Info.Created == created && s.Info.Modified == modified;
    });
    Check("deletes a readable original only if it hasn’t changed", () =>
    {
        var s = (WriteResult.Saved)f.Write("plain.md", "readable", null);
        return !f.Remove("plain.md", s.Info.Modified - 1000) && File.Exists(Path.Combine(rootDir, "plain.md"))
            && f.Remove("plain.md", s.Info.Modified) && !File.Exists(Path.Combine(rootDir, "plain.md"))
            && Fails(() => f.Remove("Ideas", 0));
    });
    Check("renames, including a change of case only", () =>
    {
        f.Write("case.md", "c", null);
        f.MakeFolder("Box");
        return f.Move("case.md", "Case.md") && Directory.GetFiles(rootDir, "Case.md").Select(x => Path.GetFileName(x)).Contains("Case.md")
            && f.Move("Box", "box") && Directory.GetDirectories(rootDir).Select(x => Path.GetFileName(x)).Contains("box")
            && f.Move("Case.md", "box/Case.md") && !f.Move("old.md", "a.md");
    });
    Check("refuses paths that leave the folder", () =>
        Fails(() => f.Path("../x.md")) && Fails(() => f.Path("a\\..\\..\\x.md")) && Fails(() => f.Path("C:x.md")) && Fails(() => f.Path("a//b.md")));
    Check("leaves no copies behind", () => !Directory.Exists(copies) || Directory.GetFiles(copies).Length == 0);
    Check("brings back a note whose saving was cut short", () =>
    {
        var g = new NotesFolder(rootDir, copies);
        Directory.CreateDirectory(copies);
        File.WriteAllText(Path.Combine(copies, "x.json"), System.Text.Json.JsonSerializer.Serialize(new { Root = g.Root, Path = "cut.md", Text = "half written" }));
        g.Recover();
        return g.Read("cut (recovered).md").Text == "half written" && Directory.GetFiles(copies).Length == 0;
    });
}
finally { try { Directory.Delete(baseDir, true); } catch (Exception) { } }

Console.WriteLine(failures == 0 ? "  All checks passed." : $"  {failures} failed.");
return failures == 0 ? 0 : 1;
