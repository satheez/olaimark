using System.Security.Cryptography;
using System.Text;
using Olaimark.Core;

namespace Olaimark;

/// <summary>
/// The Tamil spelling dictionary. It is not part of the app; it is fetched when asked for.
/// By the Thamizha team, Mozilla Public License 1.1, as kept in the Chromium project.
/// The same files as on the Mac (mac/Sources/Olaimark/TamilDictionary.swift).
/// </summary>
static class TamilDictionary
{
    const string Commit = "83a1f854454f27139f2be88340b6458a600847ca";
    const string Source = $"https://chromium.googlesource.com/chromium/deps/hunspell_dictionaries/+/{Commit}/";
    /// <summary>Each file with the identifier Git gives exactly this content.</summary>
    static readonly (string Name, string Id)[] Parts =
    [
        ("ta_IN.aff", "985b2107110dd6bff12e6321956053afdbb168ff"),
        ("ta_IN.dic", "a43995358d260fede1b830745ad22937f5adc86f"),
    ];
    static readonly HttpClient Web = new() { Timeout = TimeSpan.FromMinutes(2) };

    public static async Task Install()
    {
        var files = new List<(string, byte[])>();
        foreach (var (name, id) in Parts)
        {
            string body;
            try
            {
                using var answer = await Web.GetAsync(Source + name + "?format=TEXT");
                answer.EnsureSuccessStatusCode();
                body = await answer.Content.ReadAsStringAsync();
            }
            catch (Exception) { throw new NotesError("The dictionary couldn’t be downloaded. Check your connection and try again."); }
            // Google's server sends files as Base64 text.
            byte[] file;
            try { file = Convert.FromBase64String(body); } catch (FormatException) { file = []; }
            if (GitIdentifier(file) != id) throw new NotesError("The download wasn’t the expected file, so it wasn’t used.");
            files.Add((name, file));
        }
        Directory.CreateDirectory(Storage.Dictionaries);
        foreach (var (name, data) in files) await File.WriteAllBytesAsync(Path.Combine(Storage.Dictionaries, name), data);
        await File.WriteAllTextAsync(Path.Combine(Storage.Dictionaries, "source.txt"), "Thamizha, from the Chromium project");
    }

    /// <summary>Use a dictionary the person already has: a .dic file with its .aff file next to it.</summary>
    public static void Adopt(string dic)
    {
        var aff = Path.ChangeExtension(dic, ".aff");
        if (!File.Exists(aff)) throw new NotesError($"“{Path.GetFileName(aff)}” needs to be in the same folder as “{Path.GetFileName(dic)}”.");
        var strict = new UTF8Encoding(false, true);
        var files = new[] { ("ta_IN.aff", File.ReadAllBytes(aff)), ("ta_IN.dic", File.ReadAllBytes(dic)) };
        try { foreach (var (_, data) in files) strict.GetString(data); }
        catch (DecoderFallbackException) { throw new NotesError("The dictionary has to be saved as UTF-8."); }
        Directory.CreateDirectory(Storage.Dictionaries);
        foreach (var (name, data) in files) File.WriteAllBytes(Path.Combine(Storage.Dictionaries, name), data);
        File.WriteAllText(Path.Combine(Storage.Dictionaries, "source.txt"), $"Your file {Path.GetFileName(dic)}");
    }

    public static object Read()
    {
        string? Text(string name)
        {
            var f = Path.Combine(Storage.Dictionaries, name);
            return File.Exists(f) ? File.ReadAllText(f, Encoding.UTF8) : null;
        }
        var aff = Text("ta_IN.aff");
        var dic = Text("ta_IN.dic");
        if (aff is null || dic is null) return new { };
        return new { aff, dic, info = new { source = Text("source.txt") ?? "" } };
    }

    public static void Remove()
    {
        if (Directory.Exists(Storage.Dictionaries)) Directory.Delete(Storage.Dictionaries, true);
    }

    static string GitIdentifier(byte[] data)
    {
        var head = Encoding.UTF8.GetBytes($"blob {data.Length}\0");
        return Convert.ToHexStringLower(SHA1.HashData(head.Concat(data).ToArray()));
    }
}
