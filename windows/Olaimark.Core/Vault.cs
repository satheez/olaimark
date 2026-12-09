using System.Security.Cryptography;
using System.Text;

namespace Olaimark.Core;

/// <summary>
/// Locks and opens notes. The same format as mac/Sources/OlaimarkCore/Vault.swift and
/// scripts/open-locked-note.mjs, so a note encrypted on one opens on the others.
/// docs/ENCRYPTION.md describes it.
///
/// There is one secret: the key the person was shown when they turned encryption on.
/// It is held in memory, and with the app lock off also in Windows Credential Manager
/// (SavedKeys.cs). There is no reset, recovery key or master key.
/// </summary>
public sealed class Vault
{
    public const string FileExtension = "olai";
    const string Magic = "OLAIMARK-LOCKED-1";
    const string Alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    const int RandomLetters = 30;
    static readonly byte[] Salt = Encoding.UTF8.GetBytes("olaimark");

    readonly Dictionary<string, byte[]> masters = new();
    readonly Dictionary<string, string> held = new();
    readonly object gate = new();

    /// <summary>The keys themselves, by name, for putting in Credential Manager.</summary>
    public IReadOnlyDictionary<string, string> Held { get { lock (gate) return new Dictionary<string, string>(held); } }

    /// <summary>The key that newly locked notes use.</summary>
    public string? Current { get; private set; }

    // ---- Keys

    /// <summary>30 random letters, 150 bits, and 2 more that catch typing mistakes.</summary>
    public static string NewKey()
    {
        var body = new StringBuilder();
        for (var i = 0; i < RandomLetters; i++) body.Append(Alphabet[RandomNumberGenerator.GetInt32(32)]);
        return Grouped(body + Check(body.ToString()));
    }

    static string Grouped(string key)
    {
        var parts = new List<string>();
        for (var i = 0; i < key.Length; i += 4) parts.Add(key.Substring(i, Math.Min(4, key.Length - i)));
        return string.Join("-", parts);
    }

    static string Check(string body)
    {
        var h = SHA256.HashData(Encoding.UTF8.GetBytes("olaimark/v1/check" + body));
        return new string(new[] { Alphabet[h[0] & 31], Alphabet[h[1] & 31] });
    }

    /// <summary>Accepts lower case, any spacing, and O for 0 or I and L for 1.</summary>
    public static string Canonical(string typed)
    {
        var key = new StringBuilder();
        foreach (var c in typed.ToUpperInvariant())
        {
            if (c is '-' or '–' or '—' || char.IsWhiteSpace(c)) continue;
            key.Append(c switch { 'O' => '0', 'I' or 'L' => '1', _ => c });
        }
        var k = key.ToString();
        if (k.Length != RandomLetters + 2) throw new NotesError($"A key has 32 letters and numbers. This has {k.Length}.");
        if (!k.All(Alphabet.Contains) || Check(k[..RandomLetters]) != k[RandomLetters..])
            throw new NotesError("There’s a typing mistake in the key.");
        return k;
    }

    static byte[] Derive(byte[] input, byte[] salt, string purpose, int count = 32) =>
        HKDF.DeriveKey(HashAlgorithmName.SHA256, input, count, salt, Encoding.UTF8.GetBytes(purpose));

    /// <summary>A name for a key that says nothing about the key itself.</summary>
    public static string Identifier(string typed) =>
        Convert.ToHexStringLower(Derive(Encoding.UTF8.GetBytes(Canonical(typed)), Salt, "olaimark/v1/id", 8));

    /// <summary>Hold a key in memory, so that notes locked with it can be opened.</summary>
    public string Hold(string typed, bool makeCurrent)
    {
        var key = Canonical(typed);
        var id = Identifier(key);
        lock (gate)
        {
            masters[id] = Derive(Encoding.UTF8.GetBytes(key), Salt, "olaimark/v1/master");
            held[id] = key;
            if (makeCurrent || Current is null) Current = id;
        }
        return id;
    }

    /// <summary>Forget every key. Locked notes can't be opened again until the key is entered.</summary>
    public void Forget()
    {
        lock (gate)
        {
            foreach (var m in masters.Values) CryptographicOperations.ZeroMemory(m);
            masters.Clear();
            held.Clear();
            Current = null;
        }
    }

    // ---- Notes

    public string Seal(string text)
    {
        string current;
        byte[] master;
        lock (gate)
        {
            if (Current is null || !masters.TryGetValue(Current, out var m)) throw new NotesError("Olaimark is locked. Enter your key first.");
            current = Current;
            master = m;
        }
        // A fresh salt, and so a fresh encryption key, each time a note is saved.
        var fresh = RandomNumberGenerator.GetBytes(16);
        var header = $"{Magic} {current} {Convert.ToHexStringLower(fresh)}";
        var noteKey = Derive(master, fresh, "olaimark/v1/note");
        var plain = Encoding.UTF8.GetBytes(text);
        var nonce = RandomNumberGenerator.GetBytes(12);
        var cipher = new byte[plain.Length];
        var tag = new byte[16];
        using (var aes = new AesGcm(noteKey, 16)) aes.Encrypt(nonce, plain, cipher, tag, Encoding.UTF8.GetBytes(header));
        // The same layout as CryptoKit's "combined": nonce, then the text, then the tag.
        var combined = new byte[12 + cipher.Length + 16];
        nonce.CopyTo(combined, 0);
        cipher.CopyTo(combined, 12);
        tag.CopyTo(combined, 12 + cipher.Length);
        return header + "\n" + Convert.ToBase64String(combined) + "\n";
    }

    sealed record Parts(string Header, string Id, byte[] Salt, byte[] Body);

    static Parts? Split(string file)
    {
        var lines = file.Split(new[] { '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries);
        if (lines.Length != 2) return null;
        var words = lines[0].Split(' ');
        if (words.Length != 3 || words[0] != Magic || words[1].Length != 16 || words[2].Length != 32) return null;
        try
        {
            return new Parts(lines[0], words[1], Convert.FromHexString(words[2]), Convert.FromBase64String(lines[1]));
        }
        catch (FormatException) { return null; }
    }

    /// <summary>Which key locked this file.</summary>
    public static string? IdentifierOfFile(string file) => Split(file)?.Id;

    /// <summary>Null when the key for it hasn't been entered. Throws when the file is damaged or was tampered with.</summary>
    public string? Open(string file)
    {
        var p = Split(file) ?? throw new NotesError("This locked note is damaged.");
        byte[]? master;
        lock (gate) masters.TryGetValue(p.Id, out master);
        if (master is null) return null;
        if (p.Body.Length < 28) throw new NotesError("This locked note is damaged.");
        var noteKey = Derive(master, p.Salt, "olaimark/v1/note");
        var nonce = p.Body.AsSpan(0, 12);
        var cipher = p.Body.AsSpan(12, p.Body.Length - 28);
        var tag = p.Body.AsSpan(p.Body.Length - 16);
        var plain = new byte[cipher.Length];
        try
        {
            using var aes = new AesGcm(noteKey, 16);
            aes.Decrypt(nonce, cipher, tag, plain, Encoding.UTF8.GetBytes(p.Header));
            return new UTF8Encoding(false, true).GetString(plain);
        }
        catch (Exception e) when (e is CryptographicException or ArgumentException) { throw new NotesError("This locked note is damaged."); }
    }
}
