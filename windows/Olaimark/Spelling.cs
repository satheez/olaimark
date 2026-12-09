using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;

namespace Olaimark;

/// <summary>
/// English spelling, with Windows' own spelling checker (Windows 8 and later). Tamil is checked
/// by the interface itself, with the Hunspell dictionary. If Windows' checker can't be reached,
/// nothing is marked as misspelled.
/// </summary>
sealed class Spelling
{
    ISpellCheckerFactory? factory;
    readonly Dictionary<string, ISpellChecker?> checkers = new();
    bool failed;

    ISpellCheckerFactory? Factory()
    {
        if (factory is not null || failed) return factory;
        try
        {
            var type = Type.GetTypeFromCLSID(new Guid("7AB36653-1796-484B-BDFA-E74F1DB7C1DC"), true)!;
            factory = (ISpellCheckerFactory)Activator.CreateInstance(type)!;
        }
        catch (Exception) { failed = true; }
        return factory;
    }

    public List<string> Languages()
    {
        var found = new List<string>();
        try
        {
            var all = Factory()?.GetSupportedLanguages();
            if (all is null) return found;
            var one = new string[1];
            while (all.Next(1, one, IntPtr.Zero) == 0) found.Add(one[0]);
        }
        catch (Exception) { }
        return found;
    }

    /// <summary>The checker for a language, or the closest one: "en" can mean "en-US" or "en-GB".</summary>
    ISpellChecker? For(string language)
    {
        var tag = language.Replace('_', '-');
        if (checkers.TryGetValue(tag, out var known)) return known;
        ISpellChecker? made = null;
        try
        {
            var f = Factory();
            if (f is not null)
            {
                var all = Languages();
                var pick = all.FirstOrDefault(l => l.Equals(tag, StringComparison.OrdinalIgnoreCase))
                    ?? (tag.Equals("en", StringComparison.OrdinalIgnoreCase) && all.Contains("en-US") ? "en-US" : null)
                    ?? all.FirstOrDefault(l => l.StartsWith(tag.Split('-')[0] + "-", StringComparison.OrdinalIgnoreCase));
                if (pick is not null) made = f.CreateSpellChecker(pick);
            }
        }
        catch (Exception) { made = null; }
        checkers[tag] = made;
        return made;
    }

    /// <summary>One answer per word: is it misspelled?</summary>
    public bool[] Check(List<string> words, string language)
    {
        var wrong = new bool[words.Count];
        var checker = For(language);
        if (checker is null) return wrong;
        for (var i = 0; i < words.Count; i++)
        {
            try
            {
                var errors = checker.Check(words[i]);
                if (errors.Next(out var error) == 0 && error != IntPtr.Zero)
                {
                    wrong[i] = true;
                    Marshal.Release(error);
                }
                Marshal.ReleaseComObject(errors);
            }
            catch (Exception) { }
        }
        return wrong;
    }

    public List<string> Suggest(string word, string language)
    {
        var found = new List<string>();
        try
        {
            var list = For(language)?.Suggest(word);
            if (list is null) return found;
            var one = new string[1];
            while (found.Count < 6 && list.Next(1, one, IntPtr.Zero) == 0) found.Add(one[0]);
            Marshal.ReleaseComObject(list);
        }
        catch (Exception) { }
        return found;
    }

    // Windows' spelling checker, as declared in spellcheck.h. Only the methods used are declared,
    // in their order in the interface.

    [ComImport, Guid("8E018A9D-2415-4677-BF08-794EA61F94BB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISpellCheckerFactory
    {
        IEnumString GetSupportedLanguages();
        [return: MarshalAs(UnmanagedType.Bool)] bool IsSupported([MarshalAs(UnmanagedType.LPWStr)] string languageTag);
        ISpellChecker CreateSpellChecker([MarshalAs(UnmanagedType.LPWStr)] string languageTag);
    }

    [ComImport, Guid("B6FD0B71-E2BC-4653-8D05-F197E412770B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISpellChecker
    {
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetLanguageTag();
        IEnumSpellingError Check([MarshalAs(UnmanagedType.LPWStr)] string text);
        IEnumString Suggest([MarshalAs(UnmanagedType.LPWStr)] string word);
    }

    [ComImport, Guid("803E3BD4-2828-4410-8290-418D1D73C762"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IEnumSpellingError
    {
        [PreserveSig] int Next(out IntPtr value);
    }
}
