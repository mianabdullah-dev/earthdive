using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

static class EarthDiveLauncher
{
    [STAThread]
    static void Main()
    {
        try
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            string electronExe = Path.Combine(baseDir, "node_modules", "electron", "dist", "electron.exe");
            if (!File.Exists(electronExe))
            {
                MessageBox.Show("EarthDive runtime not found at:\n" + electronExe + "\n\nRun 'npm install' in " + baseDir, "EarthDive", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }
            var psi = new ProcessStartInfo
            {
                FileName = electronExe,
                Arguments = "\"" + baseDir + "\"",
                WorkingDirectory = baseDir,
                UseShellExecute = false
            };
            Process.Start(psi);
        }
        catch (Exception ex)
        {
            MessageBox.Show("Failed to launch EarthDive:\n" + ex.Message, "EarthDive", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}