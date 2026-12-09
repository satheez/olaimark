using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace Olaimark;

/// <summary>The window: a web view showing the interface, which never leaves its one page.</summary>
sealed class MainForm : Form
{
    /// <summary>The interface's own address. It maps to the folder next to Olaimark.exe and nothing else.</summary>
    public const string Host = "app.olaimark.example";
    public const string Origin = "https://" + Host;

    public WebView2 Web { get; } = new() { Dock = DockStyle.Fill };
    readonly Bridge bridge;
    string theme = "system";
    bool appeared, closing, closeNow;

    public MainForm()
    {
        Text = "Olaimark";
        try { Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath ?? Application.ExecutablePath); } catch (Exception) { }
        MinimumSize = new Size(720, 460);
        Size = new Size(1240, 820);
        StartPosition = FormStartPosition.CenterScreen;
        KeyPreview = false;
        Controls.Add(Web);
        bridge = new Bridge(this);
        RestorePlace();
        theme = SavedTheme();
        BackColor = Dark ? Color.FromArgb(27, 31, 29) : Color.White;
        Web.DefaultBackgroundColor = BackColor;

        Load += async (_, _) => await Start();
        Activated += (_, _) => Tell("changed()");
        Deactivate += (_, _) => Tell("flush()");
        FormClosing += OnClosing;
        FormClosed += (_, _) =>
        {
            SystemEvents.PowerModeChanged -= OnPower;
            SystemEvents.SessionSwitch -= OnSession;
            SystemEvents.UserPreferenceChanged -= OnPreference;
        };
        // Lock when nobody is at the computer: it sleeps, it is locked, or the session is left.
        SystemEvents.PowerModeChanged += OnPower;
        SystemEvents.SessionSwitch += OnSession;
        SystemEvents.UserPreferenceChanged += OnPreference;
    }

    void OnPower(object? sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Suspend) BeginInvoke(() => Tell("lock()"));
    }

    void OnSession(object? sender, SessionSwitchEventArgs e)
    {
        if (e.Reason is SessionSwitchReason.SessionLock or SessionSwitchReason.ConsoleDisconnect or SessionSwitchReason.RemoteDisconnect or SessionSwitchReason.SessionLogoff)
            BeginInvoke(() => Tell("lock()"));
    }

    void OnPreference(object? sender, UserPreferenceChangedEventArgs e)
    {
        if (theme == "system") BeginInvoke(() => SetTheme("system"));
    }

    static string? FindPage()
    {
        var page = Path.Combine(AppContext.BaseDirectory, "web", "index.html");
        return File.Exists(page) ? page : null;
    }

    async Task Start()
    {
        var page = FindPage();
        if (page is null)
        {
            MessageBox.Show(this, "Its interface is missing. Download Olaimark again.", "Olaimark is incomplete", MessageBoxButtons.OK, MessageBoxIcon.Error);
            closeNow = true;
            Close();
            return;
        }
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, Storage.WebData);
            await Web.EnsureCoreWebView2Async(env);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            var go = MessageBox.Show(this,
                "Olaimark needs the Microsoft Edge WebView2 Runtime, which comes with Windows 11 and most Windows 10 computers. Open Microsoft’s download page?",
                "Olaimark needs WebView2", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
            if (go == DialogResult.Yes) Bridge.OpenLink("https://developer.microsoft.com/microsoft-edge/webview2/");
            closeNow = true;
            Close();
            return;
        }

        var core = Web.CoreWebView2;
        var s = core.Settings;
#if DEBUG
        s.AreDevToolsEnabled = true;
#else
        s.AreDevToolsEnabled = false;
#endif
        s.AreDefaultContextMenusEnabled = false; // the interface has its own
        s.AreBrowserAcceleratorKeysEnabled = false; // so Ctrl+F, Ctrl+P and the like reach the interface
        s.IsStatusBarEnabled = false;
        s.IsZoomControlEnabled = false;
        s.AreHostObjectsAllowed = false;
        s.IsGeneralAutofillEnabled = false;
        s.IsPasswordAutosaveEnabled = false;
        s.IsSwipeNavigationEnabled = false;
        s.IsWebMessageEnabled = true;

        core.SetVirtualHostNameToFolderMapping(Host, Path.GetDirectoryName(page)!, CoreWebView2HostResourceAccessKind.Deny);
        core.WebMessageReceived += bridge.Receive;
        core.NavigationStarting += (_, e) =>
        {
            if (!e.Uri.StartsWith(Origin + "/", StringComparison.Ordinal)) e.Cancel = true;
        };
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            try { Bridge.OpenLink(e.Uri); } catch (Exception) { }
        };
        core.PermissionRequested += (_, e) =>
        {
            e.State = e.PermissionKind == CoreWebView2PermissionKind.ClipboardRead ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
        };
        core.ProcessFailed += (_, e) =>
        {
            if (e.ProcessFailedKind is CoreWebView2ProcessFailedKind.RenderProcessExited or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive) core.Reload();
        };
        SetTheme(theme);
        core.Navigate(Origin + "/index.html");
    }

    // ---- Talking to the interface

    public void Tell(string call)
    {
        if (Web.CoreWebView2 is null || IsDisposed) return;
        _ = Web.CoreWebView2.ExecuteScriptAsync($"void window.olaimark?.{call}");
    }

    public void Appear()
    {
        if (appeared) return;
        appeared = true;
        Activate();
        Web.Focus();
    }

    /// <summary>Cut, copy and paste from the interface's own menus, as if typed.</summary>
    public void Edit(string action)
    {
        var keys = action switch { "cut" => "^x", "copy" => "^c", "paste" => "^v", _ => null };
        if (keys is null) return;
        Web.Focus();
        SendKeys.Send(keys);
    }

    // ---- Theme

    bool Dark => theme switch
    {
        "dark" => true,
        "light" => false,
        _ => Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1) is int light && light == 0,
    };

    public void SetTheme(string name)
    {
        theme = name;
        if (Web.CoreWebView2 is { } core)
        {
            core.Profile.PreferredColorScheme = name switch
            {
                "dark" => CoreWebView2PreferredColorScheme.Dark,
                "light" => CoreWebView2PreferredColorScheme.Light,
                _ => CoreWebView2PreferredColorScheme.Auto,
            };
        }
        // A dark title bar for a dark theme (Windows 10 version 2004 and later).
        var dark = Dark ? 1 : 0;
        if (IsHandleCreated) DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        var dark = Dark ? 1 : 0;
        DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
    }

    static string SavedTheme()
    {
        try
        {
            if (File.Exists(Storage.Settings) && JsonDocument.Parse(File.ReadAllText(Storage.Settings)).RootElement.TryGetProperty("theme", out var t) && t.ValueKind == JsonValueKind.String)
                return t.GetString() ?? "system";
        }
        catch (Exception) { }
        return "system";
    }

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    // ---- The key on the clipboard

    /// <summary>
    /// Puts the key on the clipboard, asks Windows not to keep it in clipboard history or sync it
    /// to other devices, and clears it after a minute.
    /// </summary>
    public void CopySecret(string text)
    {
        var data = new DataObject();
        data.SetData(DataFormats.UnicodeText, text);
        data.SetData("ExcludeClipboardContentFromMonitorProcessing", new MemoryStream(new byte[4]));
        data.SetData("CanIncludeInClipboardHistory", new MemoryStream(new byte[4]));
        data.SetData("CanUploadToCloudClipboard", new MemoryStream(new byte[4]));
        Clipboard.SetDataObject(data, true);
        var mine = GetClipboardSequenceNumber();
        var timer = new System.Windows.Forms.Timer { Interval = 60_000 };
        timer.Tick += (_, _) =>
        {
            timer.Dispose();
            if (GetClipboardSequenceNumber() == mine) Clipboard.Clear();
        };
        timer.Start();
    }

    [DllImport("user32.dll")]
    static extern uint GetClipboardSequenceNumber();

    // ---- Saving before closing

    async void OnClosing(object? sender, FormClosingEventArgs e)
    {
        if (closeNow || !appeared || Web.CoreWebView2 is null) { SavePlace(); return; }
        e.Cancel = true;
        if (closing) return;
        closing = true;
        var saved = await bridge.Flush(TimeSpan.FromSeconds(8));
        closing = false;
        if (!saved)
        {
            var answer = MessageBox.Show(this,
                "The notes folder can’t be written to right now. If you close Olaimark, those changes are lost.",
                "Your last changes aren’t saved", MessageBoxButtons.OKCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
            if (answer != DialogResult.OK) return;
        }
        closeNow = true;
        Close();
    }

    // ---- Where the window was

    sealed record Place(int X, int Y, int Width, int Height, bool Maximized);

    void RestorePlace()
    {
        try
        {
            if (!File.Exists(Storage.Window)) return;
            var p = JsonSerializer.Deserialize<Place>(File.ReadAllText(Storage.Window));
            if (p is null || p.Width < 400 || p.Height < 300) return;
            var bounds = new Rectangle(p.X, p.Y, p.Width, p.Height);
            if (!Screen.AllScreens.Any(sc => sc.WorkingArea.IntersectsWith(bounds))) return;
            StartPosition = FormStartPosition.Manual;
            Bounds = bounds;
            if (p.Maximized) WindowState = FormWindowState.Maximized;
        }
        catch (Exception) { }
    }

    void SavePlace()
    {
        try
        {
            var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            Storage.WriteAtomically(Storage.Window, JsonSerializer.Serialize(new Place(b.X, b.Y, b.Width, b.Height, WindowState == FormWindowState.Maximized)));
        }
        catch (Exception) { }
    }
}
