using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Olaimark;

static class Program
{
    [STAThread]
    static void Main()
    {
        // One window at a time: a second start brings the first one forward instead.
        using var only = new Mutex(true, @"Local\Olaimark-" + Environment.UserName, out var first);
        if (!first)
        {
            var me = Environment.ProcessId;
            var other = Process.GetProcessesByName("Olaimark").FirstOrDefault(p => p.Id != me && p.MainWindowHandle != IntPtr.Zero);
            if (other is not null)
            {
                ShowWindow(other.MainWindowHandle, 9); // restore if minimised
                SetForegroundWindow(other.MainWindowHandle);
            }
            return;
        }
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }

    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr window, int command);

    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr window);
}
