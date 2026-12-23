using System;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using Microsoft.Web.WebView2.Wpf;
using Microsoft.Web.WebView2.Core;

namespace Lotwise;
public class Launcher : Window {
    private readonly WebView2 web = new();
    private readonly TextBlock note = new(){ Margin = new Thickness(12) };
    private readonly Uri origin;

    [STAThread]
    public static void Main() => new Application().Run(new Launcher());

    public Launcher() {
        using var stream = typeof(Launcher).Assembly.GetManifestResourceStream("Lotwise.host.txt")!;
        using var file = new StreamReader(stream);
        origin = new Uri("https://" + file.ReadToEnd().Trim() + "/");
        Title = "Lotwise";
        Width = 1250; Height = 860; MinWidth = 440; MinHeight = 380;
        var frame = new DockPanel();
        var bar = new StackPanel {Orientation = Orientation.Horizontal,
            Background = new SolidColorBrush(Color.FromRgb(198,160,109))};
        void ActionButton(string title, Key key, Action act) {
            var button = new Button {Content=title, Padding=new Thickness(12,6,12,6), Margin=new Thickness(4)};
            button.Click += (_,_) => act();
            bar.Children.Add(button);
            PreviewKeyDown += (_, e) => {
                if (e.Key == key && Keyboard.Modifiers == ModifierKeys.Control) {act(); e.Handled=true;}
            };
        }
        ActionButton("Back", Key.Left, () => { if (web.CanGoBack) web.GoBack(); });
        ActionButton("Updates", Key.U, () => { web.Source = new Uri(origin, "updates"); });
        ActionButton("Refresh", Key.R, () => web.CoreWebView2?.Reload());
        ActionButton("Print", Key.P, () => web.CoreWebView2?.ShowPrintUI());
        DockPanel.SetDock(bar, Dock.Top); frame.Children.Add(bar);
        DockPanel.SetDock(note, Dock.Top); frame.Children.Add(note);
        frame.Children.Add(web); Content=frame;
        Loaded += Start;
        Closed += (_,_) => web.Dispose();
    }
    private async void Start(object sender, RoutedEventArgs args) {
        try {
            var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Lotwise", "Web");
            var env = await CoreWebView2Environment.CreateAsync(null, folder);
            await web.EnsureCoreWebView2Async(env);
            var core = web.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.NewWindowRequested += (_, e) => e.Handled=true;
            core.NavigationStarting += (_,e) => {
                if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out var u) || u.Scheme != "https" ||
                    !u.IsDefaultPort || u.Host != origin.Host || u.UserInfo.Length > 0) e.Cancel=true;
            };
            core.NavigationCompleted += (_,e) => {
                note.Visibility = e.IsSuccess ? Visibility.Collapsed : Visibility.Visible;
                note.Text = e.IsSuccess ? "" : "Check your connection and press Refresh.";
            };
            web.Source = new Uri(origin, "browse");
        } catch (Exception) {
            note.Text = "Lotwise needs Microsoft Edge WebView2. Check the installation and reopen the app.";
        }
    }
}
