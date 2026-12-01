using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using Windows.Media;
using Windows.Media.Playback;
using Windows.Storage;
using Windows.Storage.Streams;

internal static class MediaControls
{
    private const string AppId = "com.kaike.kmusic.desktop";
    private static readonly object OutputLock = new object();

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

    public sealed class TrackState
    {
        public string title { get; set; }
        public string artist { get; set; }
        public string artwork { get; set; }
        public bool playing { get; set; }
        public bool canNext { get; set; }
        public bool canPrevious { get; set; }
    }

    [MTAThread]
    private static void Main(string[] args)
    {
        if (args.Length == 3 && args[0] == "--taskbar-window")
        {
            long handle;
            if (!long.TryParse(args[1], out handle) || handle == 0) return;
            var window = new IntPtr(handle);
            WindowProperties.Set(window, 2, "\"" + args[2] + "\"");
            WindowProperties.Set(window, 4, "KMusic");
            WindowProperties.Set(window, 3, args[2] + ",0");
            WindowProperties.Set(window, 5, AppId + ".player");
            return;
        }
        SetCurrentProcessExplicitAppUserModelID(AppId);
        Console.InputEncoding = System.Text.Encoding.UTF8;
        Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        var serializer = new JavaScriptSerializer { MaxJsonLength = 16384 };
        using (var player = new MediaPlayer())
        {
            player.CommandManager.IsEnabled = false;
            var controls = player.SystemMediaTransportControls;
            controls.IsEnabled = false;
            controls.IsPlayEnabled = true;
            controls.IsPauseEnabled = true;
            controls.IsStopEnabled = true;
            controls.ButtonPressed += (sender, action) =>
            {
                lock (OutputLock) Console.WriteLine(action.Button.ToString());
            };

            var update = controls.DisplayUpdater;
            update.Type = MediaPlaybackType.Music;
            string lastTitle = null, lastArtist = null, lastArtwork = null;
            string line;
            while ((line = Console.ReadLine()) != null)
            {
                var state = serializer.Deserialize<TrackState>(line);
                if (String.IsNullOrEmpty(state.title))
                {
                    controls.PlaybackStatus = MediaPlaybackStatus.Stopped;
                    controls.IsEnabled = false;
                    continue;
                }

                if (state.title != lastTitle || state.artist != lastArtist || state.artwork != lastArtwork)
                {
                    update.MusicProperties.Title = state.title;
                    update.MusicProperties.Artist = state.artist ?? "";
                    update.Thumbnail = GetThumbnail(state.artwork, args.Length > 0 ? args[0] : null);
                    update.Update();
                    lastTitle = state.title;
                    lastArtist = state.artist;
                    lastArtwork = state.artwork;
                }

                controls.IsEnabled = true;
                controls.IsNextEnabled = state.canNext;
                controls.IsPreviousEnabled = state.canPrevious;
                controls.PlaybackStatus = state.playing ? MediaPlaybackStatus.Playing : MediaPlaybackStatus.Paused;
            }
            controls.IsEnabled = false;
        }
    }

    private static RandomAccessStreamReference GetThumbnail(string artwork, string fallback)
    {
        Uri uri;
        if (Uri.TryCreate(artwork, UriKind.Absolute, out uri) && uri.Scheme == "https")
        {
            try { return RandomAccessStreamReference.CreateFromUri(uri); }
            catch (Exception error) { Console.Error.WriteLine(error.Message); }
        }
        if (!String.IsNullOrEmpty(fallback) && File.Exists(fallback))
        {
            try
            {
                var file = StorageFile.GetFileFromPathAsync(fallback);
                for (int attempt = 0; attempt < 100 && file.Status == Windows.Foundation.AsyncStatus.Started; ++attempt)
                    Thread.Sleep(10);
                if (file.Status == Windows.Foundation.AsyncStatus.Completed)
                    return RandomAccessStreamReference.CreateFromFile(file.GetResults());
            }
            catch (Exception error) { Console.Error.WriteLine(error.Message); }
        }
        return null;
    }
}

internal static class WindowProperties {
 [StructLayout(LayoutKind.Sequential)] struct Key { public Guid fmtid; public uint pid; }
 [StructLayout(LayoutKind.Explicit, Size=24)] struct Value {
  [FieldOffset(0)] public ushort vt;
  [FieldOffset(8)] public IntPtr ptr;
 }
 [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 interface Store {
   void Count(out uint count);
   void At(uint index,out Key key);
   void Get(ref Key key,out Value value);
   void Set(ref Key key,ref Value value);
   void Commit();
 }
 [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr window,ref Guid iid,[MarshalAs(UnmanagedType.Interface)]out Store store);
 public static void Set(IntPtr window, uint id,string text) {
   var iid=typeof(Store).GUID;
   Store store;
   Marshal.ThrowExceptionForHR(SHGetPropertyStoreForWindow(window,ref iid,out store));
   var key=new Key {fmtid=new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),pid=id};
   var value=new Value{vt=31,ptr=Marshal.StringToCoTaskMemUni(text)};
   try {store.Set(ref key,ref value);store.Commit();}
   finally {Marshal.FreeCoTaskMem(value.ptr); Marshal.ReleaseComObject(store);}
 }
}
