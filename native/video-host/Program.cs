using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DLboxVideoHost
{
    static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

        private static readonly IntPtr DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = new IntPtr(-4);

        [STAThread]
        static int Main(string[] args)
        {
            try
            {
                if (!SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2))
                {
                    SetProcessDPIAware();
                }
            }
            catch
            {
                try { SetProcessDPIAware(); } catch { }
            }

            try
            {
                string ver = CoreWebView2Environment.GetAvailableBrowserVersionString();
                if (string.IsNullOrEmpty(ver))
                {
                    return 42;
                }
            }
            catch
            {
                return 42;
            }

            string url = "";
            string userDataDir = "";
            string title = "DLbox";
            string iconPath = "";
            int width = 1280;
            int height = 740;

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (a == "--url" && i + 1 < args.Length) { url = args[++i]; }
                else if (a == "--user-data-dir" && i + 1 < args.Length) { userDataDir = args[++i]; }
                else if (a == "--title" && i + 1 < args.Length) { title = args[++i]; }
                else if (a == "--icon" && i + 1 < args.Length) { iconPath = args[++i]; }
                else if (a == "--width" && i + 1 < args.Length) { int.TryParse(args[++i], out width); }
                else if (a == "--height" && i + 1 < args.Length) { int.TryParse(args[++i], out height); }
            }

            if (string.IsNullOrEmpty(url))
            {
                return 1;
            }

            if (width < 560) width = 1280;
            if (height < 340) height = 740;

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new VideoHostForm(url, userDataDir, title, iconPath, width, height));
            return 0;
        }
    }

    [ComImport]
    [Guid("602D4995-B13A-429B-A66E-1935E44F4317")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ITaskbarList2
    {
        [PreserveSig] int HrInit();
        [PreserveSig] int AddTab(IntPtr hwnd);
        [PreserveSig] int DeleteTab(IntPtr hwnd);
        [PreserveSig] int ActivateTab(IntPtr hwnd);
        [PreserveSig] int SetActiveAlt(IntPtr hwnd);
        [PreserveSig] int MarkFullscreenWindow(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)] bool fFullscreen);
    }

    internal class VideoHostForm : Form
    {
        private const int WM_ERASEBKGND = 0x0014;
        private const int WM_NCLBUTTONDOWN = 0x00A1;
        private const int HTCAPTION = 2;
        private const int WS_MINIMIZEBOX = 0x00020000;
        private const int WS_SYSMENU = 0x00080000;
        private const int GCLP_HBRBACKGROUND = -10;
        private const int BLACK_BRUSH = 4;
        private const int VK_LBUTTON = 0x01;

        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWCP_DONOTROUND = 1;
        private const int DWMWCP_ROUND = 2;

        [StructLayout(LayoutKind.Sequential)]
        private struct MARGINS
        {
            public int Left;
            public int Right;
            public int Top;
            public int Bottom;
        }

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll", EntryPoint = "SetClassLongPtr")]
        private static extern IntPtr SetClassLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("gdi32.dll")]
        private static extern IntPtr GetStockObject(int fnObject);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("dwmapi.dll")]
        private static extern int DwmExtendFrameIntoClientArea(IntPtr hWnd, ref MARGINS pMarInset);

        private readonly string _url;
        private readonly string _userDataDir;
        private readonly WebView2 _webView;
        private ITaskbarList2 _taskbarList = null;

        private bool _isMaximized = false;
        private bool _isFullscreen = false;
        private bool _wasMaximizedBeforeFs = false;
        private Rectangle _normalBounds = Rectangle.Empty;

        private bool _lastNotifiedMax = false;
        private bool _lastNotifiedPin = false;
        private bool _lastNotifiedFs = false;

        // Smooth edge-resize tracking for pure borderless window
        private Timer _resizeTimer = null;
        private string _resizeEdge = "";
        private Point _resizeStartMouse = Point.Empty;
        private Rectangle _resizeStartBounds = Rectangle.Empty;

        public VideoHostForm(string url, string userDataDir, string title, string iconPath, int width, int height)
        {
            _url = url;
            _userDataDir = userDataDir;

            Text = string.IsNullOrEmpty(title) ? "DLbox" : title;
            BackColor = Color.Black;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = true;
            MinimizeBox = true;
            MaximizeBox = false;

            double dpiScale = 1.0;
            try
            {
                using (Graphics g = Graphics.FromHwnd(IntPtr.Zero))
                {
                    if (g.DpiX > 0) dpiScale = g.DpiX / 96.0;
                }
            }
            catch { }
            if (dpiScale < 1.0) dpiScale = 1.0;

            Rectangle work = Screen.PrimaryScreen != null ? Screen.PrimaryScreen.WorkingArea : new Rectangle(0, 0, 1920, 1080);
            int maxW = (int)(work.Width * 0.88);
            int maxH = (int)(work.Height * 0.88);
            int targetW = Math.Min(maxW, (int)Math.Round(width * dpiScale));
            int targetH = Math.Min(maxH, (int)Math.Round(height * dpiScale));
            int minW = Math.Min(maxW, (int)Math.Round(720 * dpiScale));
            int minH = Math.Min(maxH, (int)Math.Round(420 * dpiScale));
            if (targetW < minW) targetW = minW;
            if (targetH < minH) targetH = minH;

            MinimumSize = new Size(minW, minH);
            StartPosition = FormStartPosition.Manual;
            Rectangle initBounds = new Rectangle(
                work.Left + (work.Width - targetW) / 2,
                work.Top + (work.Height - targetH) / 2,
                targetW,
                targetH
            );
            Bounds = initBounds;
            _normalBounds = initBounds;

            if (!string.IsNullOrEmpty(iconPath) && File.Exists(iconPath))
            {
                try { Icon = new Icon(iconPath); } catch { }
            }

            _webView = new WebView2();
            _webView.Dock = DockStyle.Fill;
            _webView.DefaultBackgroundColor = Color.Black;
            Controls.Add(_webView);

            Load += OnFormLoad;
            LocationChanged += OnFormMovedOrResized;
            SizeChanged += OnFormMovedOrResized;
            FormClosed += delegate { StopEdgeResize(); };
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                // Keep minimize-on-taskbar-click and taskbar system menu while staying 100% borderless
                cp.Style |= WS_MINIMIZEBOX | WS_SYSMENU;
                return cp;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try
            {
                SetClassLongPtr64(Handle, GCLP_HBRBACKGROUND, GetStockObject(BLACK_BRUSH));
            }
            catch { }
            try
            {
                int dark = 1;
                DwmSetWindowAttribute(Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
            }
            catch { }
            SetWindowCornerRounded(true);
            try
            {
                MARGINS m = new MARGINS { Left = 0, Right = 0, Top = 0, Bottom = 1 };
                DwmExtendFrameIntoClientArea(Handle, ref m);
            }
            catch { }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_ERASEBKGND)
            {
                m.Result = (IntPtr)1;
                return;
            }
            base.WndProc(ref m);
        }

        private async void OnFormLoad(object sender, EventArgs e)
        {
            try
            {
                await InitWebViewAsync();
            }
            catch
            {
                Environment.ExitCode = 42;
                Close();
            }
        }

        private async Task InitWebViewAsync()
        {
            if (!string.IsNullOrEmpty(_userDataDir))
            {
                Directory.CreateDirectory(_userDataDir);
            }
            CoreWebView2EnvironmentOptions opts = new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required");
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, string.IsNullOrEmpty(_userDataDir) ? null : _userDataDir, opts);
            await _webView.EnsureCoreWebView2Async(env);

            CoreWebView2 core = _webView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;

            core.WebMessageReceived += OnWebMessageReceived;
            core.ContainsFullScreenElementChanged += OnContainsFullScreenElementChanged;
            core.NavigationCompleted += delegate { NotifyHostState(true); };

            core.Navigate(_url);
        }

        private void OnContainsFullScreenElementChanged(object sender, object e)
        {
            CoreWebView2 core = _webView.CoreWebView2;
            if (core == null) return;
            SetNativeFullscreen(core.ContainsFullScreenElement);
        }

        private void SetWindowCornerRounded(bool rounded)
        {
            try
            {
                int pref = rounded ? DWMWCP_ROUND : DWMWCP_DONOTROUND;
                DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref pref, sizeof(int));
            }
            catch { }
        }

        private void MarkTaskbarFullscreen(bool fullscreen)
        {
            try
            {
                if (_taskbarList == null)
                {
                    Type t = Type.GetTypeFromCLSID(new Guid("56FDF344-FD6D-11D0-958A-006097C9A090"));
                    if (t != null)
                    {
                        _taskbarList = (ITaskbarList2)Activator.CreateInstance(t);
                        _taskbarList.HrInit();
                    }
                }
                if (_taskbarList != null)
                {
                    _taskbarList.MarkFullscreenWindow(Handle, fullscreen);
                }
            }
            catch { }
        }

        private void OnFormMovedOrResized(object sender, EventArgs e)
        {
            if (!_isFullscreen && !_isMaximized && WindowState == FormWindowState.Normal)
            {
                Rectangle cur = Bounds;
                if (cur.Width >= MinimumSize.Width && cur.Height >= MinimumSize.Height)
                {
                    _normalBounds = cur;
                }
            }
        }

        private void SetMaximized(bool maximize)
        {
            if (_isFullscreen || maximize == _isMaximized) return;
            StopEdgeResize();
            if (maximize)
            {
                _normalBounds = Bounds;
                _isMaximized = true;
                SetWindowCornerRounded(false);
                Bounds = Screen.FromHandle(Handle).WorkingArea;
            }
            else
            {
                _isMaximized = false;
                SetWindowCornerRounded(true);
                if (!_normalBounds.IsEmpty)
                {
                    Bounds = _normalBounds;
                }
            }
            NotifyHostState(true);
        }

        private void SetNativeFullscreen(bool enterFs)
        {
            if (enterFs == _isFullscreen) return;
            StopEdgeResize();

            Screen scr = Screen.FromHandle(Handle);
            if (enterFs)
            {
                _wasMaximizedBeforeFs = _isMaximized;
                if (!_isMaximized)
                {
                    _normalBounds = Bounds;
                }
                _isFullscreen = true;
                SetWindowCornerRounded(false);
                // Pure borderless FormBorderStyle.None matching monitor Bounds covers taskbar natively with zero flicker
                Bounds = scr.Bounds;
                MarkTaskbarFullscreen(true);
            }
            else
            {
                _isFullscreen = false;
                MarkTaskbarFullscreen(false);
                if (_wasMaximizedBeforeFs)
                {
                    _isMaximized = true;
                    SetWindowCornerRounded(false);
                    Bounds = scr.WorkingArea;
                }
                else
                {
                    _isMaximized = false;
                    SetWindowCornerRounded(true);
                    Bounds = _normalBounds.IsEmpty ? scr.WorkingArea : _normalBounds;
                }
            }
            NotifyHostState(true);
        }

        private void StartDragWindow()
        {
            if (_isFullscreen) return;
            StopEdgeResize();
            if (_isMaximized)
            {
                // Smoothly restore to normal window centered horizontally under cursor before dragging
                Point cursor = Cursor.Position;
                Rectangle work = Screen.FromHandle(Handle).WorkingArea;
                double relX = work.Width > 0 ? (double)(cursor.X - work.Left) / work.Width : 0.5;
                int w = _normalBounds.Width >= MinimumSize.Width ? _normalBounds.Width : MinimumSize.Width;
                int h = _normalBounds.Height >= MinimumSize.Height ? _normalBounds.Height : MinimumSize.Height;
                int newX = cursor.X - (int)Math.Round(w * relX);
                int newY = Math.Max(work.Top, cursor.Y - 22);
                _isMaximized = false;
                SetWindowCornerRounded(true);
                Bounds = new Rectangle(newX, newY, w, h);
                _normalBounds = Bounds;
                NotifyHostState(true);
            }
            try
            {
                ReleaseCapture();
                SendMessage(Handle, WM_NCLBUTTONDOWN, (IntPtr)HTCAPTION, IntPtr.Zero);
            }
            catch { }
        }

        private void StartEdgeResize(string edge)
        {
            if (_isFullscreen || _isMaximized) return;
            StopEdgeResize();
            _resizeEdge = edge;
            _resizeStartMouse = Cursor.Position;
            _resizeStartBounds = Bounds;

            _resizeTimer = new Timer();
            _resizeTimer.Interval = 12;
            _resizeTimer.Tick += OnResizeTimerTick;
            _resizeTimer.Start();
        }

        private void StopEdgeResize()
        {
            if (_resizeTimer != null)
            {
                _resizeTimer.Stop();
                _resizeTimer.Dispose();
                _resizeTimer = null;
            }
            _resizeEdge = "";
        }

        private void OnResizeTimerTick(object sender, EventArgs e)
        {
            if ((GetAsyncKeyState(VK_LBUTTON) & 0x8000) == 0)
            {
                StopEdgeResize();
                return;
            }
            Point cur = Cursor.Position;
            int dx = cur.X - _resizeStartMouse.X;
            int dy = cur.Y - _resizeStartMouse.Y;

            int left = _resizeStartBounds.Left;
            int top = _resizeStartBounds.Top;
            int right = _resizeStartBounds.Right;
            int bottom = _resizeStartBounds.Bottom;

            if (_resizeEdge.Contains("left"))
            {
                left = Math.Min(right - MinimumSize.Width, left + dx);
            }
            if (_resizeEdge.Contains("right"))
            {
                right = Math.Max(left + MinimumSize.Width, right + dx);
            }
            if (_resizeEdge.Contains("top"))
            {
                top = Math.Min(bottom - MinimumSize.Height, top + dy);
            }
            if (_resizeEdge.Contains("bottom"))
            {
                bottom = Math.Max(top + MinimumSize.Height, bottom + dy);
            }

            Rectangle next = new Rectangle(left, top, right - left, bottom - top);
            if (next != Bounds)
            {
                Bounds = next;
                _normalBounds = next;
            }
        }

        private void NotifyHostState(bool force)
        {
            CoreWebView2 core = _webView.CoreWebView2;
            if (core == null || !IsHandleCreated) return;
            bool isMax = !_isFullscreen && _isMaximized;
            bool isPin = TopMost;
            bool isFs = _isFullscreen;
            if (!force && isMax == _lastNotifiedMax && isPin == _lastNotifiedPin && isFs == _lastNotifiedFs) return;
            _lastNotifiedMax = isMax;
            _lastNotifiedPin = isPin;
            _lastNotifiedFs = isFs;
            string script = "if (window.__dlboxHostState) window.__dlboxHostState({ maximized: "
                + (isMax ? "true" : "false")
                + ", pinned: " + (isPin ? "true" : "false")
                + ", fullscreen: " + (isFs ? "true" : "false") + " });";
            try { core.ExecuteScriptAsync(script); } catch { }
        }

        private static string JsEscapeString(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            return s
                .Replace("\\", "\\\\")
                .Replace("\"", "\\\"")
                .Replace("\r", "\\r")
                .Replace("\n", "\\n")
                .Replace("\u2028", "\\u2028")
                .Replace("\u2029", "\\u2029");
        }

        private void PickSubtitleFile()
        {
            CoreWebView2 core = _webView.CoreWebView2;
            if (core == null) return;
            using (OpenFileDialog dlg = new OpenFileDialog())
            {
                dlg.Title = "选择字幕文件";
                dlg.Filter = "字幕文件 (*.srt;*.vtt;*.ass;*.ssa;*.lrc)|*.srt;*.vtt;*.ass;*.ssa;*.lrc|所有文件 (*.*)|*.*";
                dlg.CheckFileExists = true;
                dlg.Multiselect = false;
                if (dlg.ShowDialog(this) == DialogResult.OK && File.Exists(dlg.FileName))
                {
                    try
                    {
                        byte[] bytes = File.ReadAllBytes(dlg.FileName);
                        string b64 = Convert.ToBase64String(bytes);
                        string name = Path.GetFileName(dlg.FileName);
                        string script = "if (window.__dlboxPickedSubtitle) window.__dlboxPickedSubtitle(\""
                            + JsEscapeString(name) + "\", \"" + b64 + "\");";
                        core.ExecuteScriptAsync(script);
                    }
                    catch { }
                }
            }
        }

        private void PickAudioFile()
        {
            CoreWebView2 core = _webView.CoreWebView2;
            if (core == null) return;
            using (OpenFileDialog dlg = new OpenFileDialog())
            {
                dlg.Title = "选择音轨文件";
                dlg.Filter = "音频文件 (*.mp3;*.wav;*.flac;*.m4a;*.aac;*.ogg;*.opus)|*.mp3;*.wav;*.flac;*.m4a;*.aac;*.ogg;*.opus|所有文件 (*.*)|*.*";
                dlg.CheckFileExists = true;
                dlg.Multiselect = false;
                if (dlg.ShowDialog(this) == DialogResult.OK && File.Exists(dlg.FileName))
                {
                    try
                    {
                        string name = Path.GetFileName(dlg.FileName);
                        string script = "if (window.__dlboxPickedAudio) window.__dlboxPickedAudio(\""
                            + JsEscapeString(name) + "\", \"" + JsEscapeString(dlg.FileName) + "\");";
                        core.ExecuteScriptAsync(script);
                    }
                    catch { }
                }
            }
        }

        private void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            string msg = "";
            try { msg = e.TryGetWebMessageAsString(); } catch { return; }
            if (string.IsNullOrEmpty(msg)) return;

            if (msg == "drag")
            {
                StartDragWindow();
            }
            else if (msg == "minimize")
            {
                WindowState = FormWindowState.Minimized;
            }
            else if (msg == "toggle-maximize")
            {
                SetMaximized(!_isMaximized);
            }
            else if (msg == "toggle-fullscreen")
            {
                SetNativeFullscreen(!_isFullscreen);
            }
            else if (msg == "exit-fullscreen")
            {
                if (_isFullscreen) SetNativeFullscreen(false);
            }
            else if (msg == "toggle-pin")
            {
                TopMost = !TopMost;
                NotifyHostState(true);
            }
            else if (msg == "close")
            {
                Close();
            }
            else if (msg == "pick-subtitle")
            {
                BeginInvoke((Action)PickSubtitleFile);
            }
            else if (msg == "pick-audio")
            {
                BeginInvoke((Action)PickAudioFile);
            }
            else if (msg.StartsWith("title:"))
            {
                string nextTitle = msg.Substring(6).Trim();
                if (!string.IsNullOrEmpty(nextTitle)) Text = nextTitle;
            }
            else if (msg.StartsWith("resize:"))
            {
                string edge = msg.Substring(7);
                if (!string.IsNullOrEmpty(edge)) StartEdgeResize(edge);
            }
        }
    }
}
