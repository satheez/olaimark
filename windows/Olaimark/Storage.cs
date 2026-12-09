namespace Olaimark;

/// <summary>The app's own files. Notes are never kept here.</summary>
static class Storage
{
    public static string Support => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Olaimark");
    public static string Settings => Path.Combine(Support, "settings.json");
    public static string Recovery => Path.Combine(Support, "Recovery");
    public static string Dictionaries => Path.Combine(Support, "Dictionaries");
    public static string Window => Path.Combine(Support, "window.json");

    /// <summary>The web view's own cache. Holds no notes: the page keeps nothing in browser storage.</summary>
    public static string WebData => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Olaimark", "WebView2");

    /// <summary>Used when the person picks Documents at first start.</summary>
    public static string UsualFolder => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Olaimark");

    /// <summary>Writes a whole file, so it is never left half written.</summary>
    public static void WriteAtomically(string file, string text)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        var temp = file + ".new";
        File.WriteAllText(temp, text, new System.Text.UTF8Encoding(false));
        File.Move(temp, file, true);
    }
}
