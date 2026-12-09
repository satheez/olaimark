using System.Runtime.InteropServices;
using System.Text;
using FILETIME = System.Runtime.InteropServices.ComTypes.FILETIME;

namespace Olaimark.Core;

/// <summary>
/// The key, kept in Windows Credential Manager while the app lock is off. That is how
/// Olaimark opens encrypted notes by itself. While the lock is on, nothing is kept here.
/// Entries are stored for this computer only, so they don't roam with the account.
/// </summary>
public sealed class SavedKeys(string service)
{
    public static readonly SavedKeys App = new("Olaimark notes key");
    const uint Generic = 1;
    const uint LocalMachine = 2;
    const int NotFound = 1168;

    string Target(string name) => $"{service}/{name}";

    static NotesError Trouble(string what) =>
        new($"{what} Windows Credential Manager answered: {new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error()).Message}");

    /// <summary>The names of the keys that are kept. Doesn't read the keys themselves.</summary>
    public List<string> Names()
    {
        var names = new List<string>();
        if (!CredEnumerate($"{service}/*", 0, out var count, out var list))
        {
            if (Marshal.GetLastWin32Error() == NotFound) return names;
            throw Trouble("The saved key couldn’t be listed.");
        }
        try
        {
            for (var i = 0; i < count; i++)
            {
                var c = Marshal.PtrToStructure<Credential>(Marshal.ReadIntPtr(list, i * IntPtr.Size));
                if (c.TargetName?.StartsWith(service + "/", StringComparison.Ordinal) == true) names.Add(c.TargetName[(service.Length + 1)..]);
            }
        }
        finally { CredFree(list); }
        return names;
    }

    public string? Read(string name)
    {
        if (!CredRead(Target(name), Generic, 0, out var found))
        {
            if (Marshal.GetLastWin32Error() == NotFound) return null;
            throw Trouble("The saved key couldn’t be read.");
        }
        try
        {
            var c = Marshal.PtrToStructure<Credential>(found);
            var bytes = new byte[c.CredentialBlobSize];
            if (c.CredentialBlobSize > 0) Marshal.Copy(c.CredentialBlob, bytes, 0, bytes.Length);
            return Encoding.UTF8.GetString(bytes);
        }
        finally { CredFree(found); }
    }

    public void Save(string key, string name)
    {
        var bytes = Encoding.UTF8.GetBytes(key);
        var blob = Marshal.AllocHGlobal(bytes.Length);
        try
        {
            Marshal.Copy(bytes, 0, blob, bytes.Length);
            var c = new Credential
            {
                Type = Generic,
                TargetName = Target(name),
                Comment = "Opens your Olaimark notes",
                CredentialBlobSize = (uint)bytes.Length,
                CredentialBlob = blob,
                Persist = LocalMachine,
                UserName = name,
            };
            if (!CredWrite(ref c, 0)) throw Trouble("The key couldn’t be saved.");
        }
        finally
        {
            for (var i = 0; i < bytes.Length; i++) Marshal.WriteByte(blob, i, 0);
            Marshal.FreeHGlobal(blob);
        }
        if (Read(name) != key) throw new NotesError("Windows Credential Manager didn’t keep the key.");
    }

    public void Remove(string name)
    {
        if (!CredDelete(Target(name), Generic, 0) && Marshal.GetLastWin32Error() != NotFound) throw Trouble("The saved key couldn’t be removed.");
    }

    /// <summary>Remove every key but one, or all of them, and make sure they are gone.</summary>
    public void Clear(string? kept = null)
    {
        foreach (var name in Names()) if (name != kept) Remove(name);
        if (Names().Any(n => n != kept)) throw new NotesError("The key is still in Windows Credential Manager.");
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Credential
    {
        public uint Flags;
        public uint Type;
        public string? TargetName;
        public string? Comment;
        public FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist;
        public uint AttributeCount;
        public IntPtr Attributes;
        public string? TargetAlias;
        public string? UserName;
    }

    [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredWrite(ref Credential credential, uint flags);

    [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredRead(string target, uint type, uint flags, out IntPtr credential);

    [DllImport("advapi32.dll", EntryPoint = "CredDeleteW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredDelete(string target, uint type, uint flags);

    [DllImport("advapi32.dll", EntryPoint = "CredEnumerateW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredEnumerate(string? filter, uint flags, out int count, out IntPtr credentials);

    [DllImport("advapi32.dll")]
    static extern void CredFree(IntPtr buffer);
}
