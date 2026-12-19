param(
    [int]$ExcludePid = 0
)

$ErrorActionPreference = 'Stop'

$utf8NoBom = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom

$csharpCode = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

public static class EarthDiveUIA
{
    private static int _excludePid = 0;
    private static IntPtr _lastTargetHwnd = IntPtr.Zero;

    public static void Init(int excludePid)
    {
        _excludePid = excludePid;
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
        catch { try { SetProcessDPIAware(); } catch { } }
    }

    #region Win32 P/Invoke

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsZoomed(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    private static extern IntPtr WindowFromPoint(POINT Point);

    [DllImport("user32.dll")]
    private static extern IntPtr GetAncestor(IntPtr hwnd, uint gaFlags);

    private const uint GA_ROOT = 2;

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindowEx(IntPtr hwndParent, IntPtr hwndChildAfter, string lpszClass, string lpszWindow);

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

    [DllImport("user32.dll")]
    private static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    private static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    private static extern short VkKeyScan(char ch);

    [DllImport("user32.dll")]
    private static extern uint MapVirtualKey(uint uCode, uint uMapType);

    private const int GWL_EXSTYLE = -20;
    private const int WS_EX_TOOLWINDOW = 0x00000080;
    private const int DWMWA_CLOAKED = 14;

    private const uint INPUT_MOUSE = 0;
    private const uint INPUT_KEYBOARD = 1;

    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP = 0x0004;
    private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    private const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    private const uint MOUSEEVENTF_WHEEL = 0x0800;
    private const uint MOUSEEVENTF_HWHEEL = 0x01000;

    private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    private const uint KEYEVENTF_KEYUP = 0x0002;
    private const uint KEYEVENTF_UNICODE = 0x0004;

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT { public uint type; public InputUnion U; }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT
    {
        public int dx; public int dy; public uint mouseData;
        public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT
    {
        public ushort wVk; public ushort wScan; public uint dwFlags;
        public uint time; public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct HARDWAREINPUT
    {
        public uint uMsg; public ushort wParamL; public ushort wParamH;
    }

    #endregion

    private static bool IsExcludedWindow(IntPtr hwnd)
    {
        if (hwnd == IntPtr.Zero) return true;
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        if (_excludePid > 0 && (int)pid == _excludePid) return true;
        string title = GetTitle(hwnd);
        if (string.Equals(title, "EarthDive", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(title, "EarthDiveOverlay", StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    private static bool IsCloaked(IntPtr hwnd)
    {
        try
        {
            int cloaked = 0;
            int hr = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, Marshal.SizeOf(typeof(int)));
            return hr == 0 && cloaked != 0;
        }
        catch { return false; }
    }

    private static string GetTitle(IntPtr hwnd)
    {
        int len = GetWindowTextLength(hwnd);
        if (len <= 0) return "";
        var sb = new StringBuilder(len + 1);
        GetWindowText(hwnd, sb, sb.Capacity);
        return sb.ToString();
    }

    private static string GetClass(IntPtr hwnd)
    {
        var sb = new StringBuilder(128);
        GetClassName(hwnd, sb, sb.Capacity);
        return sb.ToString();
    }

    private static IntPtr FindDesktopListViewHwnd()
    {
        IntPtr progman = FindWindow("Progman", "Program Manager");
        if (progman != IntPtr.Zero)
        {
            IntPtr defView = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
            if (defView != IntPtr.Zero)
            {
                IntPtr lv = FindWindowEx(defView, IntPtr.Zero, "SysListView32", null);
                if (lv != IntPtr.Zero) return lv;
            }
        }
        IntPtr found = IntPtr.Zero;
        EnumWindows((hWnd, lParam) =>
        {
            IntPtr defView = FindWindowEx(hWnd, IntPtr.Zero, "SHELLDLL_DefView", null);
            if (defView != IntPtr.Zero)
            {
                IntPtr lv = FindWindowEx(defView, IntPtr.Zero, "SysListView32", null);
                if (lv != IntPtr.Zero) { found = lv; return false; }
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    private static IntPtr ResolveTargetWindow()
    {
        IntPtr fg = GetForegroundWindow();
        if (fg != IntPtr.Zero && !IsExcludedWindow(fg) && IsWindowVisible(fg) && !IsCloaked(fg))
        {
            string cls = GetClass(fg);
            if (cls == "Progman" || cls == "WorkerW")
            {
                _lastTargetHwnd = fg;
                return fg;
            }
            string title = GetTitle(fg);
            if (!string.IsNullOrEmpty(title))
            {
                _lastTargetHwnd = fg;
                return fg;
            }
        }

        if (_lastTargetHwnd != IntPtr.Zero && !IsExcludedWindow(_lastTargetHwnd) && IsWindow(_lastTargetHwnd) && IsWindowVisible(_lastTargetHwnd) && !IsIconic(_lastTargetHwnd) && !IsCloaked(_lastTargetHwnd))
        {
            return _lastTargetHwnd;
        }

        IntPtr found = IntPtr.Zero;
        EnumWindows((hWnd, lParam) =>
        {
            if (!IsExcludedWindow(hWnd) && IsWindowVisible(hWnd) && !IsIconic(hWnd) && !IsCloaked(hWnd))
            {
                int exStyle = GetWindowLong(hWnd, GWL_EXSTYLE);
                if ((exStyle & WS_EX_TOOLWINDOW) == 0)
                {
                    string t = GetTitle(hWnd);
                    if (!string.IsNullOrWhiteSpace(t) && t != "Windows Input Experience" && t != "Program Manager")
                    {
                        found = hWnd;
                        return false;
                    }
                }
            }
            return true;
        }, IntPtr.Zero);

        if (found != IntPtr.Zero)
        {
            _lastTargetHwnd = found;
            return found;
        }

        // Never fall back to EarthDive itself — return IntPtr.Zero so GetUiTree scans the Windows Desktop!
        return IsExcludedWindow(fg) ? IntPtr.Zero : fg;
    }

    private static void EnsureTargetFocused()
    {
        IntPtr fg = GetForegroundWindow();
        if (IsExcludedWindow(fg) && _lastTargetHwnd != IntPtr.Zero && IsWindow(_lastTargetHwnd))
        {
            SetForegroundWindow(_lastTargetHwnd);
            Thread.Sleep(25);
        }
    }

    public class UiElementDto
    {
        public int id;
        public string role;
        public string name;
        public int x;
        public int y;
        public int l;
        public int t;
        public int w;
        public int h;
        public string area;
    }

    public class UiTreeResult
    {
        public long hwnd;
        public string title;
        public string process;
        public bool isMaximized;
        public List<UiElementDto> elements;
    }

    private static string ShortRole(ControlType ct)
    {
        if (ct == ControlType.Button) return "Button";
        if (ct == ControlType.Edit) return "Edit";
        if (ct == ControlType.Document) return "Edit";
        if (ct == ControlType.TabItem) return "Tab";
        if (ct == ControlType.MenuItem) return "Menu";
        if (ct == ControlType.Hyperlink) return "Link";
        if (ct == ControlType.CheckBox) return "Check";
        if (ct == ControlType.RadioButton) return "Radio";
        if (ct == ControlType.ComboBox) return "Select";
        if (ct == ControlType.ListItem) return "Item";
        if (ct == ControlType.TreeItem) return "Tree";
        if (ct == ControlType.Slider) return "Slider";
        if (ct == ControlType.SplitButton) return "Button";
        if (ct == ControlType.DataItem) return "Item";
        if (ct == ControlType.Text) return "Text";
        return null;
    }

    private static bool IsInteractiveRole(ControlType ct)
    {
        return ct == ControlType.Button
            || ct == ControlType.Edit
            || ct == ControlType.TabItem
            || ct == ControlType.MenuItem
            || ct == ControlType.Hyperlink
            || ct == ControlType.CheckBox
            || ct == ControlType.RadioButton
            || ct == ControlType.ComboBox
            || ct == ControlType.ListItem
            || ct == ControlType.TreeItem
            || ct == ControlType.Slider
            || ct == ControlType.SplitButton
            || ct == ControlType.DataItem;
    }

    private static CacheRequest BuildSubtreeCacheRequest()
    {
        var cr = new CacheRequest();
        cr.Add(AutomationElement.ControlTypeProperty);
        cr.Add(AutomationElement.NameProperty);
        cr.Add(AutomationElement.BoundingRectangleProperty);
        cr.Add(AutomationElement.IsOffscreenProperty);
        cr.Add(AutomationElement.IsEnabledProperty);
        cr.TreeScope = TreeScope.Element | TreeScope.Subtree;
        cr.TreeFilter = Automation.ControlViewCondition;
        return cr;
    }

    private static void ScanHandle(
        IntPtr hwnd,
        string areaLabel,
        List<UiElementDto> outList,
        HashSet<string> seen,
        Rectangle virtualScreen,
        Rectangle clipRect,
        Stopwatch sw,
        long deadlineMs,
        int maxAdd,
        int maxDepth,
        int maxVisited)
    {
        if (hwnd == IntPtr.Zero || sw.ElapsedMilliseconds >= deadlineMs || maxAdd <= 0) return;

        // Single-RPC Subtree CacheRequest: fetches the entire window tree in ONE cross-process COM call,
        // then walks CachedChildren in-memory in ~5ms (finds 100% of File Explorer drives, sidebar TreeItems, etc.)!
        var cacheReq = BuildSubtreeCacheRequest();
        AutomationElement root = null;
        try
        {
            using (cacheReq.Activate())
            {
                root = AutomationElement.FromHandle(hwnd);
            }
        }
        catch { return; }
        if (root == null) return;

        var queue = new Queue<Tuple<AutomationElement, int, string, bool>>();
        queue.Enqueue(Tuple.Create(root, 0, "", false));

        int added = 0;
        int visited = 0;
        int textCount = 0;

        // Walk CachedChildren purely in-memory (~3-5ms) — never skip walking after fetch succeeded!
        while (queue.Count > 0 && visited < maxVisited && added < maxAdd)
        {
            var item = queue.Dequeue();
            var el = item.Item1;
            int depth = item.Item2;
            string parentName = item.Item3;
            bool parentIsItem = item.Item4;
            visited++;

            string thisNodeName = parentName;
            bool thisIsItem = parentIsItem;

            try
            {
                if (depth > 0)
                {
                    var c = el.Cached;
                    var ct = c.ControlType;
                    string rawName = (c.Name ?? "").Trim();
                    bool isItemContainer = (ct == ControlType.TabItem || ct == ControlType.ListItem || ct == ControlType.TreeItem || ct == ControlType.DataItem || ct == ControlType.MenuItem);
                    if (isItemContainer && !string.IsNullOrEmpty(rawName))
                    {
                        thisNodeName = rawName.Length > 36 ? rawName.Substring(0, 36) : rawName;
                        thisIsItem = true;
                    }
                    else if (ct == ControlType.TitleBar || ct == ControlType.Window)
                    {
                        thisNodeName = "";
                        thisIsItem = false;
                    }

                    if (!c.IsOffscreen && c.IsEnabled)
                    {
                        var rect = c.BoundingRectangle;
                        if (!rect.IsEmpty && !double.IsInfinity(rect.Width) && !double.IsInfinity(rect.Height) && rect.Width >= 4 && rect.Height >= 4)
                        {
                            int cx = (int)Math.Round(rect.Left + rect.Width / 2.0);
                            int cy = (int)Math.Round(rect.Top + rect.Height / 2.0);
                            bool onScreen = cx >= virtualScreen.Left && cx <= virtualScreen.Right && cy >= virtualScreen.Top && cy <= virtualScreen.Bottom;

                            // Check if element is clipped by bottom/right edge of a small unmaximized window
                            bool isClipped = false;
                            if (!clipRect.IsEmpty && areaLabel == "Window")
                            {
                                if (rect.Top >= clipRect.Bottom - 28 || rect.Left >= clipRect.Right - 8)
                                {
                                    onScreen = false;
                                }
                                else if (rect.Bottom > clipRect.Bottom - 26)
                                {
                                    isClipped = true;
                                    // Keep click point inside the visible top sliver if still clickable
                                    cy = (int)Math.Round(rect.Top + Math.Max(4.0, (clipRect.Bottom - 26 - rect.Top) / 2.0));
                                }
                            }

                            if (onScreen)
                            {
                                bool interactive = IsInteractiveRole(ct);
                                bool focusableDoc = (ct == ControlType.Document && rect.Height < 600);
                                bool clickableText = (ct == ControlType.Text && textCount < 22 && !string.IsNullOrWhiteSpace(rawName) && rawName.Length <= 48 && rect.Width >= 16 && rect.Height >= 10 && rect.Height <= 80);

                                if (interactive || focusableDoc || clickableText)
                                {
                                    string name = rawName;
                                    name = name.Replace("\r", " ").Replace("\n", " ").Trim();
                                    while (name.Contains("  ")) name = name.Replace("  ", " ");

                                    string lowerName = name.ToLowerInvariant();
                                    if (lowerName == "close" && !parentIsItem && ct == ControlType.Button)
                                    {
                                        name = "Close Window";
                                    }
                                    else if (parentIsItem && (lowerName == "close" || lowerName == "more" || lowerName == "options" || lowerName == "edit" || lowerName == "delete" || lowerName == "remove" || lowerName == "reply" || lowerName == "open")
                                        && !string.IsNullOrEmpty(parentName)
                                        && !string.Equals(parentName, name, StringComparison.OrdinalIgnoreCase))
                                    {
                                        name = name + " [" + parentName + "]";
                                    }

                                    if (isClipped) name = name + " [clipped]";
                                    if (name.Length > 62) name = name.Substring(0, 62) + "...";

                                    if (!string.IsNullOrEmpty(name) || ct == ControlType.Edit)
                                    {
                                        if (string.IsNullOrEmpty(name)) name = "Input";
                                        string role = ShortRole(ct) ?? "Ctrl";
                                        string dedupKey = areaLabel + "|" + role + "|" + name + "|" + (cx / 14) + "|" + (cy / 14);
                                        if (!seen.Contains(dedupKey))
                                        {
                                            seen.Add(dedupKey);
                                            if (ct == ControlType.Text) textCount++;
                                            outList.Add(new UiElementDto
                                            {
                                                id = outList.Count + 1,
                                                role = role,
                                                name = name,
                                                x = cx,
                                                y = cy,
                                                l = (int)Math.Round(rect.Left),
                                                t = (int)Math.Round(rect.Top),
                                                w = (int)Math.Round(rect.Width),
                                                h = (int)Math.Round(rect.Height),
                                                area = areaLabel
                                            });
                                            added++;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if (depth < maxDepth)
                {
                    AutomationElementCollection children = null;
                    try { children = el.CachedChildren; } catch { continue; }
                    if (children != null)
                    {
                        int limit = Math.Min(children.Count, 100);
                        for (int i = 0; i < limit; i++)
                        {
                            queue.Enqueue(Tuple.Create(children[i], depth + 1, thisNodeName, thisIsItem));
                        }
                    }
                }
            }
            catch
            {
                // Ignore transient ElementNotAvailable
            }
        }
    }

    public static UiTreeResult GetUiTree(int maxElements)
    {
        if (maxElements <= 0) maxElements = 250;
        var sw = Stopwatch.StartNew();

        IntPtr hwnd = ResolveTargetWindow();
        var result = new UiTreeResult
        {
            hwnd = hwnd.ToInt64(),
            title = "",
            process = "",
            isMaximized = false,
            elements = new List<UiElementDto>()
        };

        Rectangle virtualScreen = SystemInformation.VirtualScreen;
        var seen = new HashSet<string>();

        string fgClass = hwnd != IntPtr.Zero ? GetClass(hwnd) : "";
        bool fgIsDesktop = (fgClass == "Progman" || fgClass == "WorkerW");
        Rectangle winClip = Rectangle.Empty;

        if (hwnd != IntPtr.Zero)
        {
            result.title = fgIsDesktop ? "Windows Desktop" : GetTitle(hwnd);
            result.isMaximized = !fgIsDesktop && IsZoomed(hwnd);
            uint pid = 0;
            GetWindowThreadProcessId(hwnd, out pid);
            try { result.process = Process.GetProcessById((int)pid).ProcessName; }
            catch { result.process = "unknown"; }

            if (!fgIsDesktop)
            {
                RECT r;
                if (GetWindowRect(hwnd, out r))
                {
                    winClip = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                }
            }
        }

        // 1. Active Window (single-RPC Subtree CacheRequest!) or Desktop ONLY when Desktop is focused
        if (fgIsDesktop || hwnd == IntPtr.Zero)
        {
            IntPtr desktopLv = FindDesktopListViewHwnd();
            ScanHandle(desktopLv, "Desktop", result.elements, seen, virtualScreen, Rectangle.Empty, sw, 1800, 80, 4, 400);
        }
        else
        {
            ScanHandle(hwnd, "Window", result.elements, seen, virtualScreen, winClip, sw, 2400, 250, 18, 2800);
        }

        // 2. Windows Taskbar (Start, Search, Chrome, Fiverr, Explorer, running/pinned apps)
        IntPtr taskbar = FindWindow("Shell_TrayWnd", null);
        if (taskbar != IntPtr.Zero && sw.ElapsedMilliseconds < 2900)
        {
            ScanHandle(taskbar, "Taskbar", result.elements, seen, virtualScreen, Rectangle.Empty, sw, 3200, 30, 8, 400);
        }

        return result;
    }

    // Smooth cursor glide with physical user-override detection (returns false if user took over mouse)
    private static bool GlideTo(int targetX, int targetY, int durationMs)
    {
        POINT start;
        GetCursorPos(out start);

        double dist = Math.Sqrt(Math.Pow(targetX - start.X, 2) + Math.Pow(targetY - start.Y, 2));
        int steps = dist < 20 ? 4 : Math.Min(20, Math.Max(10, (int)(dist / 45)));
        int dur = dist < 20 ? 35 : durationMs;
        int sleepPerStep = Math.Max(4, dur / steps);

        int prevX = start.X;
        int prevY = start.Y;
        bool cursorResponded = false;

        for (int i = 1; i <= steps; i++)
        {
            if (i >= 3 && cursorResponded)
            {
                POINT curActual;
                GetCursorPos(out curActual);
                if (Math.Abs(curActual.X - prevX) > 100 || Math.Abs(curActual.Y - prevY) > 100)
                {
                    return false;
                }
            }

            double t = (double)i / steps;
            double ease = 1.0 - Math.Pow(1.0 - t, 3.0);
            int curX = (int)Math.Round(start.X + (targetX - start.X) * ease);
            int curY = (int)Math.Round(start.Y + (targetY - start.Y) * ease);
            SetCursorPos(curX, curY);
            if (i == 1)
            {
                POINT check;
                GetCursorPos(out check);
                cursorResponded = (Math.Abs(check.X - curX) <= 15 && Math.Abs(check.Y - curY) <= 15);
            }
            prevX = curX;
            prevY = curY;
            Thread.Sleep(sleepPerStep);
        }
        SetCursorPos(targetX, targetY);
        Thread.Sleep(15);
        return true;
    }

    public static bool MoveMouse(int targetX, int targetY)
    {
        return GlideTo(targetX, targetY, 85);
    }

    public static bool MoveAndClick(int targetX, int targetY, string button, bool doubleClick)
    {
        if (!GlideTo(targetX, targetY, 95)) return false;

        // If EarthDive currently holds focus, activate the window under the cursor FIRST
        // so Click 1 of a double_click is NEVER eaten by window activation!
        if (doubleClick && IsExcludedWindow(GetForegroundWindow()))
        {
            IntPtr ptWin = WindowFromPoint(new POINT { X = targetX, Y = targetY });
            if (ptWin != IntPtr.Zero)
            {
                IntPtr rootWin = GetAncestor(ptWin, GA_ROOT);
                if (rootWin != IntPtr.Zero && !IsExcludedWindow(rootWin))
                {
                    SetForegroundWindow(rootWin);
                    Thread.Sleep(45);
                }
            }
        }

        uint downFlag = MOUSEEVENTF_LEFTDOWN;
        uint upFlag = MOUSEEVENTF_LEFTUP;
        string btn = (button ?? "left").ToLowerInvariant();
        if (btn == "right") { downFlag = MOUSEEVENTF_RIGHTDOWN; upFlag = MOUSEEVENTF_RIGHTUP; }
        else if (btn == "middle") { downFlag = MOUSEEVENTF_MIDDLEDOWN; upFlag = MOUSEEVENTF_MIDDLEUP; }

        SendMouseFlags(downFlag, upFlag);
        if (doubleClick)
        {
            Thread.Sleep(90);
            SendMouseFlags(downFlag, upFlag);
        }
        return true;
    }

    public static bool ClickAndType(int targetX, int targetY, string text, bool clearFirst, bool submit)
    {
        if (!MoveAndClick(targetX, targetY, "left", false)) return false;
        Thread.Sleep(60);
        if (clearFirst)
        {
            PressHotkey(new[] { "ctrl", "a" });
            Thread.Sleep(25);
            PressHotkey(new[] { "backspace" });
            Thread.Sleep(25);
        }
        if (!string.IsNullOrEmpty(text))
        {
            TypeText(text);
        }
        if (submit)
        {
            Thread.Sleep(30);
            PressHotkey(new[] { "enter" });
        }
        return true;
    }

    public static bool Drag(int x1, int y1, int x2, int y2)
    {
        if (!GlideTo(x1, y1, 120)) return false;
        var down = new INPUT { type = INPUT_MOUSE };
        down.U.mi.dwFlags = MOUSEEVENTF_LEFTDOWN;
        SendInput(1, new[] { down }, Marshal.SizeOf(typeof(INPUT)));
        Thread.Sleep(35);

        bool completed = GlideTo(x2, y2, 180);

        var up = new INPUT { type = INPUT_MOUSE };
        up.U.mi.dwFlags = MOUSEEVENTF_LEFTUP;
        SendInput(1, new[] { up }, Marshal.SizeOf(typeof(INPUT)));
        return completed;
    }

    private static void SendMouseFlags(uint downFlag, uint upFlag)
    {
        var down = new INPUT { type = INPUT_MOUSE };
        down.U.mi.dwFlags = downFlag;
        SendInput(1, new[] { down }, Marshal.SizeOf(typeof(INPUT)));
        Thread.Sleep(25);

        var up = new INPUT { type = INPUT_MOUSE };
        up.U.mi.dwFlags = upFlag;
        SendInput(1, new[] { up }, Marshal.SizeOf(typeof(INPUT)));
    }

    public static void Scroll(int dx, int dy)
    {
        EnsureTargetFocused();
        var list = new List<INPUT>();
        if (dy != 0)
        {
            var inp = new INPUT { type = INPUT_MOUSE };
            inp.U.mi.dwFlags = MOUSEEVENTF_WHEEL;
            inp.U.mi.mouseData = unchecked((uint)(dy * 120));
            list.Add(inp);
        }
        if (dx != 0)
        {
            var inp = new INPUT { type = INPUT_MOUSE };
            inp.U.mi.dwFlags = MOUSEEVENTF_HWHEEL;
            inp.U.mi.mouseData = unchecked((uint)(dx * 120));
            list.Add(inp);
        }
        if (list.Count > 0)
        {
            SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
        }
    }

    public static void TypeText(string text)
    {
        if (string.IsNullOrEmpty(text)) return;
        EnsureTargetFocused();

        // Fast, reliable batched Unicode SendInput (16 chars per batch)
        var batch = new List<INPUT>(36);
        foreach (char c in text)
        {
            if (c == '\r') continue;
            if (c == '\n' || c == '\t')
            {
                if (batch.Count > 0)
                {
                    SendInput((uint)batch.Count, batch.ToArray(), Marshal.SizeOf(typeof(INPUT)));
                    batch.Clear();
                    Thread.Sleep(8);
                }
                ushort vk = (c == '\n') ? (ushort)0x0D : (ushort)0x09;
                SendVkKey(vk, false);
                SendVkKey(vk, true);
                Thread.Sleep(10);
            }
            else
            {
                var down = new INPUT { type = INPUT_KEYBOARD };
                down.U.ki.wScan = (ushort)c;
                down.U.ki.dwFlags = KEYEVENTF_UNICODE;
                var up = new INPUT { type = INPUT_KEYBOARD };
                up.U.ki.wScan = (ushort)c;
                up.U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
                batch.Add(down);
                batch.Add(up);

                if (batch.Count >= 32)
                {
                    SendInput((uint)batch.Count, batch.ToArray(), Marshal.SizeOf(typeof(INPUT)));
                    batch.Clear();
                    Thread.Sleep(6);
                }
            }
        }
        if (batch.Count > 0)
        {
            SendInput((uint)batch.Count, batch.ToArray(), Marshal.SizeOf(typeof(INPUT)));
        }
    }

    private static void SendVkKey(ushort vk, bool keyUp)
    {
        var inp = new INPUT { type = INPUT_KEYBOARD };
        inp.U.ki.wVk = vk;
        inp.U.ki.wScan = (ushort)MapVirtualKey(vk, 0);
        uint flags = keyUp ? KEYEVENTF_KEYUP : 0;
        if (IsExtendedKey(vk)) flags |= KEYEVENTF_EXTENDEDKEY;
        inp.U.ki.dwFlags = flags;
        SendInput(1, new[] { inp }, Marshal.SizeOf(typeof(INPUT)));
    }

    private static bool IsExtendedKey(ushort vk)
    {
        return vk == 0x21 || vk == 0x22 || vk == 0x23 || vk == 0x24
            || vk == 0x25 || vk == 0x26 || vk == 0x27 || vk == 0x28
            || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C;
    }

    private static ushort ResolveVk(string key)
    {
        string k = (key ?? "").Trim().ToLowerInvariant();
        switch (k)
        {
            case "ctrl": case "control": return 0x11;
            case "alt": case "menu": return 0x12;
            case "shift": return 0x10;
            case "win": case "meta": case "cmd": case "super": return 0x5B;
            case "enter": case "return": return 0x0D;
            case "tab": return 0x09;
            case "esc": case "escape": return 0x1B;
            case "space": case "spacebar": return 0x20;
            case "backspace": case "back": return 0x08;
            case "delete": case "del": return 0x2E;
            case "insert": case "ins": return 0x2D;
            case "home": return 0x24;
            case "end": return 0x23;
            case "pageup": case "pgup": return 0x21;
            case "pagedown": case "pgdn": return 0x22;
            case "left": return 0x25;
            case "up": return 0x26;
            case "right": return 0x27;
            case "down": return 0x28;
            case "f1": return 0x70;
            case "f2": return 0x71;
            case "f3": return 0x72;
            case "f4": return 0x73;
            case "f5": return 0x74;
            case "f6": return 0x75;
            case "f7": return 0x76;
            case "f8": return 0x77;
            case "f9": return 0x78;
            case "f10": return 0x79;
            case "f11": return 0x7A;
            case "f12": return 0x7B;
            case "plus": case "=": return 0xBB;
            case "minus": case "-": return 0xBD;
            case "/": case "slash": return 0xBF;
            case ".": case "period": return 0xBE;
            case ",": case "comma": return 0xBC;
            default:
                if (k.Length == 1)
                {
                    short v = VkKeyScan(k[0]);
                    if (v != -1) return (ushort)(v & 0xFF);
                }
                return 0;
        }
    }

    public static void PressHotkey(string[] keys)
    {
        if (keys == null || keys.Length == 0) return;
        EnsureTargetFocused();

        var vks = new List<ushort>();
        foreach (string k in keys)
        {
            ushort vk = ResolveVk(k);
            if (vk != 0) vks.Add(vk);
        }
        if (vks.Count == 0) return;

        for (int i = 0; i < vks.Count; i++)
        {
            SendVkKey(vks[i], false);
            Thread.Sleep(12);
        }
        Thread.Sleep(20);
        for (int i = vks.Count - 1; i >= 0; i--)
        {
            SendVkKey(vks[i], true);
            Thread.Sleep(12);
        }
    }

    public class ScreenCaptureResult
    {
        public string base64;
        public int screenW;
        public int screenH;
        public int imgW;
        public int imgH;
        public int originX;
        public int originY;
    }

    private static ImageCodecInfo GetJpegEncoder()
    {
        foreach (var c in ImageCodecInfo.GetImageDecoders())
        {
            if (c.FormatID == ImageFormat.Jpeg.Guid) return c;
        }
        return null;
    }

    private static void DrawCoordinateGrid(Graphics g, int w, int h)
    {
        using (var pen = new Pen(Color.FromArgb(68, 0, 210, 255), 1f))
        using (var bgBrush = new SolidBrush(Color.FromArgb(165, 8, 12, 18)))
        using (var txtBrush = new SolidBrush(Color.FromArgb(235, 125, 225, 255)))
        using (var font = new Font("Consolas", 10f, FontStyle.Bold, GraphicsUnit.Pixel))
        {
            for (int x = 100; x < w; x += 100)
            {
                g.DrawLine(pen, x, 0, x, h);
                string label = x.ToString();
                g.FillRectangle(bgBrush, x - 12, 2, 24, 13);
                g.DrawString(label, font, txtBrush, x - 11, 2);
            }
            for (int y = 100; y < h; y += 100)
            {
                g.DrawLine(pen, 0, y, w, y);
                string label = y.ToString();
                g.FillRectangle(bgBrush, 2, y - 7, 24, 13);
                g.DrawString(label, font, txtBrush, 3, y - 7);
            }
        }
    }

    public static string OverlayGridOnJpeg(string base64Jpeg, long quality)
    {
        if (quality <= 0 || quality > 100) quality = 70;
        byte[] bytes = Convert.FromBase64String(base64Jpeg);
        using (var inMs = new MemoryStream(bytes))
        using (var src = new Bitmap(inMs))
        using (var bmp = new Bitmap(src.Width, src.Height, PixelFormat.Format24bppRgb))
        {
            using (var g = Graphics.FromImage(bmp))
            {
                g.DrawImage(src, 0, 0, src.Width, src.Height);
                DrawCoordinateGrid(g, bmp.Width, bmp.Height);
            }
            using (var outMs = new MemoryStream())
            {
                var encoder = GetJpegEncoder();
                if (encoder != null)
                {
                    var encParams = new EncoderParameters(1);
                    encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
                    bmp.Save(outMs, encoder, encParams);
                }
                else
                {
                    bmp.Save(outMs, ImageFormat.Jpeg);
                }
                return Convert.ToBase64String(outMs.ToArray());
            }
        }
    }

    public static ScreenCaptureResult CaptureScreen(int maxWidth, long quality)
    {
        if (maxWidth <= 0) maxWidth = 1024;
        if (quality <= 0 || quality > 100) quality = 68;

        Rectangle bounds = Screen.PrimaryScreen.Bounds;
        int imgW = bounds.Width;
        int imgH = bounds.Height;
        if (imgW > maxWidth)
        {
            double scale = (double)maxWidth / imgW;
            imgW = maxWidth;
            imgH = Math.Max(64, (int)Math.Round(bounds.Height * scale));
        }

        using (var fullBmp = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format24bppRgb))
        {
            using (var g = Graphics.FromImage(fullBmp))
            {
                g.CopyFromScreen(bounds.Left, bounds.Top, 0, 0, bounds.Size, CopyPixelOperation.SourceCopy);
            }

            using (var resized = new Bitmap(imgW, imgH, PixelFormat.Format24bppRgb))
            {
                using (var g2 = Graphics.FromImage(resized))
                {
                    g2.InterpolationMode = InterpolationMode.HighQualityBilinear;
                    g2.DrawImage(fullBmp, 0, 0, imgW, imgH);
                    DrawCoordinateGrid(g2, imgW, imgH);
                }

                using (var ms = new MemoryStream())
                {
                    var encoder = GetJpegEncoder();
                    if (encoder != null)
                    {
                        var encParams = new EncoderParameters(1);
                        encParams.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
                        resized.Save(ms, encoder, encParams);
                    }
                    else
                    {
                        resized.Save(ms, ImageFormat.Jpeg);
                    }

                    return new ScreenCaptureResult
                    {
                        base64 = Convert.ToBase64String(ms.ToArray()),
                        screenW = bounds.Width,
                        screenH = bounds.Height,
                        imgW = imgW,
                        imgH = imgH,
                        originX = bounds.Left,
                        originY = bounds.Top
                    };
                }
            }
        }
    }
}
'@

Add-Type -TypeDefinition $csharpCode -ReferencedAssemblies @(
    'UIAutomationClient',
    'UIAutomationTypes',
    'WindowsBase',
    'System.Windows.Forms',
    'System.Drawing'
)

[EarthDiveUIA]::Init($ExcludePid)

[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    if ([string]::IsNullOrWhiteSpace($line)) { continue }

    $reqId = $null
    try {
        $req = $line | ConvertFrom-Json
        $reqId = $req.id
        $cmd = $req.cmd
        $argsObj = $req.args

        $result = $null
        switch ($cmd) {
            'ping' { $result = @{ pong = $true } }
            'get_ui_tree' {
                $maxEl = 110
                if ($argsObj -and $argsObj.maxElements) { $maxEl = [int]$argsObj.maxElements }
                $tree = [EarthDiveUIA]::GetUiTree($maxEl)
                $elList = @()
                foreach ($e in $tree.elements) {
                    $elList += @{
                        id   = $e.id
                        role = $e.role
                        name = $e.name
                        x    = $e.x
                        y    = $e.y
                        l    = $e.l
                        t    = $e.t
                        w    = $e.w
                        h    = $e.h
                        area = $e.area
                    }
                }
                $result = @{
                    hwnd        = $tree.hwnd
                    title       = $tree.title
                    process     = $tree.process
                    isMaximized = $tree.isMaximized
                    elements    = $elList
                }
            }
            'move_mouse' {
                $x = [int]$argsObj.x
                $y = [int]$argsObj.y
                $ok = [EarthDiveUIA]::MoveMouse($x, $y)
                $result = @{ moved = $ok; userOverride = (-not $ok) }
            }
            'move_and_click' {
                $x = [int]$argsObj.x
                $y = [int]$argsObj.y
                $btn = if ($argsObj.button) { [string]$argsObj.button } else { 'left' }
                $dbl = [bool]$argsObj.doubleClick
                $ok = [EarthDiveUIA]::MoveAndClick($x, $y, $btn, $dbl)
                $result = @{ clicked = $ok; userOverride = (-not $ok); x = $x; y = $y }
            }
            'click_and_type' {
                $x = [int]$argsObj.x
                $y = [int]$argsObj.y
                $txt = [string]$argsObj.text
                $clr = [bool]$argsObj.clear
                $sub = [bool]$argsObj.submit
                $ok = [EarthDiveUIA]::ClickAndType($x, $y, $txt, $clr, $sub)
                $result = @{ typed = $ok; userOverride = (-not $ok) }
            }
            'drag' {
                $x1 = [int]$argsObj.x1; $y1 = [int]$argsObj.y1
                $x2 = [int]$argsObj.x2; $y2 = [int]$argsObj.y2
                $ok = [EarthDiveUIA]::Drag($x1, $y1, $x2, $y2)
                $result = @{ dragged = $ok; userOverride = (-not $ok) }
            }
            'type_text' {
                $txt = [string]$argsObj.text
                [EarthDiveUIA]::TypeText($txt)
                $result = @{ typed = $true }
            }
            'press_hotkey' {
                $keysArr = @()
                if ($argsObj.keys) {
                    foreach ($k in $argsObj.keys) { $keysArr += [string]$k }
                }
                [EarthDiveUIA]::PressHotkey([string[]]$keysArr)
                $result = @{ pressed = $true }
            }
            'scroll' {
                $dx = if ($argsObj.dx) { [int]$argsObj.dx } else { 0 }
                $dy = if ($argsObj.dy) { [int]$argsObj.dy } else { 0 }
                [EarthDiveUIA]::Scroll($dx, $dy)
                $result = @{ scrolled = $true }
            }
            'overlay_grid' {
                $b64 = [string]$argsObj.base64
                $q = if ($argsObj -and $argsObj.quality) { [long]$argsObj.quality } else { 70 }
                $outB64 = [EarthDiveUIA]::OverlayGridOnJpeg($b64, $q)
                $result = @{ base64 = $outB64 }
            }
            'capture_screen' {
                $mw = if ($argsObj -and $argsObj.maxWidth) { [int]$argsObj.maxWidth } else { 1024 }
                $q = if ($argsObj -and $argsObj.quality) { [long]$argsObj.quality } else { 68 }
                $cap = [EarthDiveUIA]::CaptureScreen($mw, $q)
                $result = @{
                    base64  = $cap.base64
                    screenW = $cap.screenW
                    screenH = $cap.screenH
                    imgW    = $cap.imgW
                    imgH    = $cap.imgH
                    originX = $cap.originX
                    originY = $cap.originY
                }
            }
            default { throw "Unknown command: $cmd" }
        }

        $resp = @{ id = $reqId; ok = $true; result = $result } | ConvertTo-Json -Compress -Depth 6
        [Console]::Out.WriteLine($resp)
        [Console]::Out.Flush()
    }
    catch {
        $errMsg = $_.Exception.Message
        $resp = @{ id = $reqId; ok = $false; error = $errMsg } | ConvertTo-Json -Compress
        [Console]::Out.WriteLine($resp)
        [Console]::Out.Flush()
    }
}
