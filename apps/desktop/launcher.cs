// The MDCompanion.exe a player or frontend runs: it starts the program in the App folder beside it
// and waits until it closes, so frontends return only when play ends. The program finds its
// portable folder (mdcompanion.cfg, ROMs, Saves, Settings) as the one that holds App, so it runs in
// place: nothing is unpacked, nothing is written outside that folder.
// Built by apps/desktop/pack.ts with the C# compiler that comes with Windows.
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

static class Launcher {
  static string Quote(string arg) {
    var sb = new StringBuilder("\"");
    int slashes = 0;
    for (int i = 0; i < arg.Length; i++) {
      char c = arg[i];
      if (c == '\\') {
        slashes++;
      } else if (c == '"') {
        sb.Append('\\', slashes * 2 + 1).Append('"');
        slashes = 0;
      } else {
        if (slashes > 0) {
          sb.Append('\\', slashes);
          slashes = 0;
        }
        sb.Append(c);
      }
    }
    if (slashes > 0) sb.Append('\\', slashes * 2);
    sb.Append('"');
    return sb.ToString();
  }

  [STAThread]
  static int Main(string[] args) {
    string here = AppDomain.CurrentDomain.BaseDirectory;
    string program = Path.Combine(here, "App", "MDCompanion.exe");
    if (!File.Exists(program)) {
      MessageBox.Show("The App folder beside MDCompanion.exe is missing: copy the whole MD Companion folder.", "MD Companion");
      return 1;
    }
    var start = new ProcessStartInfo(program) { UseShellExecute = false };
    var quoted = new string[args.Length];
    for (int i = 0; i < args.Length; i++) quoted[i] = Quote(args[i]);
    start.Arguments = string.Join(" ", quoted);
    using (var child = Process.Start(start)) {
      if (child != null) {
        child.WaitForExit();
        return child.ExitCode;
      }
    }
    return 0;
  }
}
