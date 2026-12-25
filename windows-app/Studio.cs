using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Threading;
using System.Windows.Forms;
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]
class Studio {
    [STAThread]
    static int Main(string[] args) {
        bool first;
        using (var mutex = new Mutex(true, @"Local\openClipStudio_1", out first)) {
            if (!first) { MessageBox.Show("openClip Studio is already running."); return 1; }
            try {
                var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "openClipStudio", "1.0");
                var marker = Path.Combine(root, "installed.txt");
                var exe = Application.ExecutablePath;
                var version = new FileInfo(exe).Length.ToString();
                if (!File.Exists(marker) || File.ReadAllText(marker) != version) {
                    Application.EnableVisualStyles();
                    using (var dialog = new Form {Text="Preparing openClip Studio", Width=440, Height=105, ControlBox=false, StartPosition=FormStartPosition.CenterScreen})
                    using (var archive = ZipFile.OpenRead(exe)) {
                        var bar = new ProgressBar {Dock=DockStyle.Fill, Maximum=archive.Entries.Count};
                        dialog.Controls.Add(bar);
                        dialog.Show();
                        int n=0;
                        foreach (var entry in archive.Entries) {
                            string dest = Path.GetFullPath(Path.Combine(root,entry.FullName));
                            if (!dest.StartsWith(root + Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
                            Directory.CreateDirectory(Path.GetDirectoryName(dest));
                            if (!File.Exists(dest) || !(entry.FullName.StartsWith("clipper/music_library/") || entry.FullName=="clipper/config.yaml"))
                                entry.ExtractToFile(dest,true);
                            if (++n % 80 == 0 || entry.Length > 10000000) {bar.Value=n; Application.DoEvents();}
                        }
                        File.WriteAllText(marker,version);
                    }
                }
                if (args.Length==1 && args[0]=="--extract-only") return 0;
                var start = new ProcessStartInfo(Path.Combine(root,@"runtime\pythonw.exe"), "-I -B start.py");
                start.WorkingDirectory=root;
                start.UseShellExecute=false;
                using (var p=Process.Start(start)) {p.WaitForExit(); return p.ExitCode;}
            } catch (Exception ex) {MessageBox.Show(ex.Message,"openClip Studio"); return 1;}
        }
    }
}
