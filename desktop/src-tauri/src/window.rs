//! Nest's windows: the main window, the pixie pill and browser windows.

use std::sync::atomic::{AtomicU32, Ordering};

use tauri::{
    AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window,
};

use crate::artifact;
use crate::commands::AppState;
use crate::platform::Area;
use crate::sync::LockExt;

pub const MAIN: &str = "main";
/// The main window's smallest inside, in the page's px.
const MAIN_MIN: (f64, f64) = (1000.0, 640.0);
/// Sent to a window when it is maximized or restored; payload: the new state (bool).
pub const MAXIMIZED_EVENT: &str = "nest://maximized";
pub const PILL: &str = "pill";
/// Browser windows are labelled `browser-<n>`; no capability names them, so pages there
/// cannot call any command.
pub const BROWSER_PREFIX: &str = "browser-";
const MAIN_PAGE: &str = "desktop.html";
const PILL_PAGE: &str = "pill.html";
/// What the pill page asked for (web/src/desktop/pillSize.ts), in logical px: its shape,
/// which takes clicks, centred at the top of the window, and the window's height, never
/// less than the shape's. The window keeps its height while the pill eases closed, and the
/// shape lets clicks through there at once.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PillSize {
    pub width: f64,
    pub height: f64,
    pub room: f64,
}

impl PillSize {
    /// This size with the page's change; a new height without a room makes the window as
    /// tall as the shape.
    pub fn with(self, width: Option<f64>, height: Option<f64>, room: Option<f64>) -> Self {
        let width = width.unwrap_or(self.width).max(1.0);
        let height = height.unwrap_or(self.height).max(1.0);
        let room = match room {
            Some(room) => room,
            None if height == self.height => self.room,
            None => height,
        };
        Self {
            width,
            height,
            room: room.max(height),
        }
    }
}

// The idle pill until its page asks for its size.
pub const PILL_SIZE: PillSize = PillSize {
    width: 176.0,
    height: 34.0,
    room: 34.0,
};
const PILL_TOP_MARGIN: i32 = 8;

/// Pages of the bundled UI (tauri://localhost, or the dev server while developing).
fn is_app_url(url: &Url, dev_url: Option<&Url>) -> bool {
    let local = match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    };
    local || dev_url.is_some_and(|dev| dev.origin() == url.origin())
}

/// Whether an app window, or a frame in it, may go to `url`: only the bundled UI and
/// artifact frames. Anything else is stopped and opens nothing (B159 R09): an artifact's
/// script could otherwise open pages without a click. Links the user clicks reach the
/// system through Nest's own commands (web/src/desktop/links.ts, and the artifact bridge's
/// "Open link?" question).
fn navigation_allowed(url: &Url, dev_url: Option<&Url>) -> bool {
    is_app_url(url, dev_url) || url.scheme() == "about" || url.scheme() == artifact::SCHEME
}

/// Keeps an app window on the bundled UI.
fn app_navigation(app: &AppHandle) -> impl Fn(&Url) -> bool + Send + 'static {
    let dev_url = dev_url(app);
    move |url| navigation_allowed(url, dev_url.as_ref())
}

pub fn create_main(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let main = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App(MAIN_PAGE.into()))
        .title("Nest")
        .inner_size(1280.0, 820.0)
        // The Mac's smallest window (RootView.swift).
        .min_inner_size(MAIN_MIN.0, MAIN_MIN.1)
        .decorations(false)
        .visible(false)
        // Tauri's own file drop would take a dropped file before the page sees it; off,
        // the page's drop attaches it to the chat (B179).
        .disable_drag_drop_handler()
        .on_navigation(app_navigation(app))
        .build()?;
    #[cfg(target_os = "linux")]
    allow_microphone(&main, dev_url(app));
    Ok(main)
}

fn dev_url(app: &AppHandle) -> Option<Url> {
    if tauri::is_dev() {
        app.config().build.dev_url.clone()
    } else {
        None
    }
}

/// Whether a page may record: the microphone alone, for voice input (B154), and only on
/// Nest's own page. A camera or a screen is never given.
#[cfg(any(target_os = "linux", test))]
fn microphone_allowed(uri: &str, dev_url: Option<&Url>, audio: bool, video: bool) -> bool {
    audio
        && !video
        && uri
            .parse::<Url>()
            .is_ok_and(|url| is_app_url(&url, dev_url))
}

/// WebKitGTK keeps media streams off and turns down any request no handler answers, so the
/// mic would never start; this answers them for the main window (B154).
#[cfg(target_os = "linux")]
fn allow_microphone(main: &WebviewWindow, dev_url: Option<Url>) {
    let result = main.with_webview(move |webview| {
        use gtk::glib::prelude::Cast;
        use webkit2gtk::{
            PermissionRequestExt, SettingsExt, UserMediaPermissionRequest,
            UserMediaPermissionRequestExt, WebViewExt,
        };
        let view = webview.inner();
        if let Some(settings) = WebViewExt::settings(&view) {
            settings.set_enable_media_stream(true);
        }
        view.connect_permission_request(move |view, request| {
            let Some(media) = request.downcast_ref::<UserMediaPermissionRequest>() else {
                return false;
            };
            // The main page's address, not the asking frame's: artifact frames have no
            // `allow="microphone"`, so WebKit refuses their requests before this runs.
            let uri = view.uri().map(|uri| uri.to_string()).unwrap_or_default();
            let audio = media.is_for_audio_device();
            let video = media.is_for_video_device();
            if microphone_allowed(&uri, dev_url.as_ref(), audio, video) {
                request.allow();
            } else {
                request.deny();
            }
            true
        });
    });
    if let Err(error) = result {
        eprintln!("nest: the microphone stays off: {error}");
    }
}

/// Brings the main window back, hidden or minimised, focused (platform::activate says how).
pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        crate::platform::activate(&window);
    }
}

/// Tells the window when its maximized state changed, so its title bar can switch
/// between the maximize and restore buttons. Resizes come often; only changes are sent.
pub fn report_maximized(window: &Window) {
    let Ok(maximized) = window.is_maximized() else {
        return;
    };
    let state = window.state::<AppState>();
    let previous = state
        .maximized
        .lock_or_recover()
        .insert(window.label().to_owned(), maximized);
    if previous != Some(maximized) {
        let _ = window
            .app_handle()
            .emit_to(window.label(), MAXIMIZED_EVENT, maximized);
    }
}

pub fn create_pill(app: &AppHandle, on_top: bool) -> tauri::Result<WebviewWindow> {
    let pill = WebviewWindowBuilder::new(app, PILL, WebviewUrl::App(PILL_PAGE.into()))
        .title("Nest pixies")
        .inner_size(PILL_SIZE.width, PILL_SIZE.room)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        // Resizable, so it can get smaller; its size is pinned by place_pill and its presses
        // kept from tao (platform::never_focus).
        .resizable(true)
        .always_on_top(on_top)
        .skip_taskbar(true)
        // Like the Mac's island it never takes the keyboard, so a click on it leaves typing
        // where it was.
        .focused(false)
        .focusable(false)
        .visible(false)
        .on_navigation(app_navigation(app))
        .build()?;
    crate::platform::never_focus(&pill);
    place_pill(&pill, PILL_SIZE)?;
    keep_pill_placed(&pill);
    Ok(pill)
}

/// The pill window's width: the open pill's (LIST_WIDTH in web/src/desktop/Pill.tsx).
const PILL_WINDOW_WIDTH: f64 = 420.0;

/// A monitor in physical px: all of it, and its work area, which bars and docks leave free.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Screen {
    pub frame: Area,
    pub work: Area,
}

fn screens(monitors: Vec<tauri::Monitor>) -> Vec<Screen> {
    let area = |x: i32, y: i32, width: u32, height: u32| Area {
        x,
        y,
        width: width as i32,
        height: height as i32,
    };
    monitors
        .iter()
        .map(|monitor| {
            let (origin, size, work) = (monitor.position(), monitor.size(), monitor.work_area());
            Screen {
                frame: area(origin.x, origin.y, size.width, size.height),
                work: area(
                    work.position.x,
                    work.position.y,
                    work.size.width,
                    work.size.height,
                ),
            }
        })
        .collect()
}

/// How far `point` is from `area`, squared; 0 inside it.
fn distance_squared(area: Area, point: (f64, f64)) -> f64 {
    let outside = |at: f64, start: i32, length: i32| {
        let (start, end) = (f64::from(start), f64::from(start + length));
        (start - at).max(at - end).max(0.0)
    };
    let across = outside(point.0, area.x, area.width);
    let down = outside(point.1, area.y, area.height);
    across * across + down * down
}

/// The monitor `point` is on (physical px), else the nearest one.
///
/// Worked out here: tauri's `monitor_from_point` takes physical px but asks GTK in GTK's own
/// units, so at 2x with two monitors it named the wrong one.
pub fn screen_at(point: (f64, f64), screens: &[Screen]) -> Option<Screen> {
    screens.iter().copied().min_by(|a, b| {
        distance_squared(a.frame, point).total_cmp(&distance_squared(b.frame, point))
    })
}

/// The middle of a window `size` big at `position`.
fn middle_of(position: (i32, i32), size: tauri::PhysicalSize<u32>) -> (f64, f64) {
    (
        f64::from(position.0) + f64::from(size.width) / 2.0,
        f64::from(position.1) + f64::from(size.height) / 2.0,
    )
}

/// Where the pill hangs on a monitor: across all of it, from the top of its work area, so
/// below a top bar.
pub fn pill_strip(screen: Screen) -> Area {
    Area {
        x: screen.frame.x,
        y: screen.work.y,
        width: screen.frame.width,
        height: screen.work.height,
    }
}

/// What decides the pill's monitor (physical px): the main window's middle where it was
/// last seen, and the monitor the pill was put on for it.
#[derive(Default)]
pub struct PillHome {
    main_middle: Option<(f64, f64)>,
    monitor: Option<Area>,
}

/// Notes where the main window is before it has moved: at `position` if given (where it was
/// last time, as a window that starts hidden is not there yet), else where it is now.
pub fn pill_starts_by_main(
    main: &WebviewWindow,
    position: Option<(i32, i32)>,
) -> tauri::Result<()> {
    let position = match position {
        Some(position) => position,
        None => {
            let at = main.outer_position()?;
            (at.x, at.y)
        }
    };
    // The inside's size, known before the window is first shown; it has no frame.
    let middle = middle_of(position, main.inner_size()?);
    let state = main.state::<AppState>();
    state.pill_home.lock_or_recover().main_middle = Some(middle);
    Ok(())
}

/// The pill follows the main window, now at `position`, to another monitor. A hidden or
/// minimised window does not move, so the pill stays on the monitor Nest was last on.
pub fn pill_follows_main(main: &Window, position: (i32, i32)) -> tauri::Result<()> {
    let middle = middle_of(position, main.outer_size()?);
    let state = main.state::<AppState>();
    let before = {
        let mut home = state.pill_home.lock_or_recover();
        home.main_middle = Some(middle);
        home.monitor
    };
    // Most moves stay on the monitor, and need no look at the monitors.
    if before.is_some_and(|monitor| distance_squared(monitor, middle) == 0.0) {
        return Ok(());
    }
    let now = screen_at(middle, &screens(main.available_monitors()?)).map(|screen| screen.frame);
    if now != before {
        if let Some(pill) = main.app_handle().get_webview_window(PILL) {
            let size = *state.pill_size.lock_or_recover();
            place_pill(&pill, size)?;
        }
    }
    Ok(())
}

/// Centres the pill window on the monitor the main window is on, at the top of its work
/// area, `size.room` tall, taking clicks only on the pill's shape centred at its top.
///
/// The window keeps one width and grows only downwards: when it grew sideways on hover, a
/// click already on its way was handled against the moved page and missed the strip. The
/// input shape follows the pill, so the window's empty sides let clicks through.
pub fn place_pill(pill: &WebviewWindow, size: PillSize) -> tauri::Result<()> {
    let PillSize {
        width,
        height,
        room,
    } = size;
    let window_width = width.max(PILL_WINDOW_WIDTH);
    let screens = screens(pill.available_monitors()?);
    let screen = {
        let state = pill.state::<AppState>();
        let mut home = state.pill_home.lock_or_recover();
        let screen = home
            .main_middle
            .and_then(|middle| screen_at(middle, &screens));
        home.monitor = screen.map(|screen| screen.frame);
        screen
    };
    let frame = crate::platform::Frame {
        // In physical px: the platform turns it into the window's own units, whose scale
        // can differ from the monitor's after the display's scale changed while Nest ran.
        monitor: screen.map(pill_strip),
        top: PILL_TOP_MARGIN,
        width: window_width.round() as i32,
        height: room.round() as i32,
        shape_width: width.round() as i32,
        shape_height: height.round() as i32,
        // The page's corners: 17 collapsed (half the 34 strip), 20 open (desktop.css).
        radius: (height / 2.0).min(20.0),
    };
    crate::diagnostics::display(&format!("pill placed: {frame:?}"));
    crate::platform::place(pill, frame);
    Ok(())
}

/// The pointer at `cursor` on the desktop in a window whose inside starts at `origin` and
/// is `size` big (all physical px), in the window's logical px; None outside the window.
pub fn pointer_in(
    cursor: (f64, f64),
    origin: (i32, i32),
    size: (u32, u32),
    scale: f64,
) -> Option<(f64, f64)> {
    let x = cursor.0 - f64::from(origin.0);
    let y = cursor.1 - f64::from(origin.1);
    let inside = x >= 0.0 && y >= 0.0 && x < f64::from(size.0) && y < f64::from(size.1);
    let scale = if scale > 0.0 { scale } else { 1.0 };
    inside.then_some((x / scale, y / scale))
}

/// Places the pill again whenever the monitors change (a new scale or resolution).
pub fn keep_pill_placed(pill: &WebviewWindow) {
    let target = pill.clone();
    crate::platform::on_monitors_changed(pill, move || {
        let size = *target.state::<AppState>().pill_size.lock_or_recover();
        let _ = place_pill(&target, size);
    });
}

/// Where a window `size` big at `position` goes to be wholly on `area` (all physical px):
/// as near as it can be, or at the area's top left when it is bigger.
pub fn clamp_into(
    position: (i32, i32),
    size: (u32, u32),
    area: (i32, i32, u32, u32),
) -> (i32, i32) {
    let axis = |at: i32, length: u32, start: i32, room: u32| {
        let end = start + room as i32 - length as i32;
        if end < start {
            start
        } else {
            at.clamp(start, end)
        }
    };
    (
        axis(position.0, size.0, area.0, area.2),
        axis(position.1, size.1, area.1, area.3),
    )
}

/// Moves the main window wholly onto the work area of the monitor under its middle (else
/// the nearest one), from `position` if given, else from where it is.
pub fn keep_main_on_screen(
    main: &WebviewWindow,
    position: Option<(i32, i32)>,
    size: Option<tauri::PhysicalSize<u32>>,
) -> tauri::Result<()> {
    if main.is_maximized()? || main.is_fullscreen()? {
        return Ok(());
    }
    let size = match size {
        Some(size) => size,
        None => main.outer_size()?,
    };
    let (x, y) = match position {
        Some(position) => position,
        None => {
            let at = main.outer_position()?;
            (at.x, at.y)
        }
    };
    let screens = screens(main.available_monitors()?);
    let Some(screen) = screen_at(middle_of((x, y), size), &screens) else {
        return Ok(());
    };
    let area = screen.work;
    let fitted = tauri::PhysicalSize::new(
        size.width.min(area.width as u32),
        size.height.min(area.height as u32),
    );
    if fitted != size {
        main.set_size(fitted)?;
    }
    let size = fitted;
    let target = clamp_into(
        (x, y),
        (size.width, size.height),
        (area.x, area.y, area.width as u32, area.height as u32),
    );
    if position.is_some() || target != (x, y) {
        main.set_position(tauri::PhysicalPosition::new(target.0, target.1))?;
    }
    Ok(())
}

/// Follows the display: on a new scale, the pages' zoom and the windows' sizes change so
/// Nest keeps its size on screen, then the main window is fitted onto the work area.
pub fn keep_main_placed(main: &WebviewWindow) {
    let target = main.clone();
    crate::platform::on_monitors_changed(main, move || {
        let _ = follow_display_scale(&target);
        // Fitted once the change has settled: right after it, the screen and the monitor's
        // work area can still be the old ones.
        let later = target.clone();
        std::thread::spawn(move || {
            std::thread::sleep(SETTLE_AFTER_DISPLAY_CHANGE);
            let main = later.clone();
            let _ = later.run_on_main_thread(move || {
                let _ = keep_main_on_screen(&main, None, None);
                if let Some(pill) = main.app_handle().get_webview_window(PILL) {
                    let size = *main.state::<AppState>().pill_size.lock_or_recover();
                    let _ = place_pill(&pill, size);
                }
            });
        });
    });
}

const SETTLE_AFTER_DISPLAY_CHANGE: std::time::Duration = std::time::Duration::from_millis(1500);

/// GTK's scale is set when Nest starts (GDK_SCALE); when the display's scale changes later,
/// GTK's follows, so every window looks as it would after a fresh start at the new scale,
/// at the same size in its own px.
pub fn follow_display_scale(main: &WebviewWindow) -> tauri::Result<()> {
    if !main.state::<AppState>().follow_display {
        return Ok(());
    }
    let gtk_scale = main.scale_factor()?;
    let display = crate::platform::read_display_scale(&|_| {});
    let scale = new_gtk_scale(
        gtk_scale,
        display.map(|display| (display.scale, display.compositor_scales_x11)),
    );
    crate::diagnostics::display(&format!(
        "display changed: GTK scale {gtk_scale}, display {display:?}, new GTK scale {scale:?}"
    ));
    if let Some(scale) = scale {
        crate::platform::set_window_scale(main, scale);
    }
    Ok(())
}

/// GTK's new scale for a display at `display` (its scale, and whether the compositor scales
/// X11 windows itself) when GTK draws at `gtk_scale`; None to leave it.
pub fn new_gtk_scale(gtk_scale: f64, display: Option<(f64, bool)>) -> Option<i32> {
    let (scale, compositor_scales) = display?;
    if compositor_scales || !scale.is_finite() {
        return None;
    }
    let wanted = scale.round().clamp(1.0, 4.0);
    ((wanted - gtk_scale).abs() > 0.01).then_some(wanted as i32)
}

/// The browser window `label`; never one of Nest's own windows.
pub fn browser_window(app: &AppHandle, label: &str) -> Result<WebviewWindow, String> {
    if !label.starts_with(BROWSER_PREFIX) {
        return Err(format!("Not a browser window: {label}"));
    }
    app.get_webview_window(label)
        .ok_or_else(|| format!("No browser window {label}"))
}

/// Sent to the main window when a browser window closes; payload: its label.
pub const BROWSER_CLOSED_EVENT: &str = "nest://browser-closed";

/// Shows `url` in the browser window `browser` and brings it forward.
pub fn navigate_browser(browser: &WebviewWindow, url: &str) -> Result<(), String> {
    let url = web_url(url)?;
    browser
        .navigate(url)
        .map_err(|error| format!("Could not open the page: {error}"))?;
    crate::platform::activate(browser);
    Ok(())
}

fn web_url(url: &str) -> Result<Url, String> {
    let parsed: Url = url
        .parse()
        .map_err(|_| format!("Not a web address: {url}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(format!(
            "Only http and https pages open in a browser window: {url}"
        ));
    }
    Ok(parsed)
}

pub fn open_browser(app: &AppHandle, url: &str, title: &str) -> Result<String, String> {
    static NEXT: AtomicU32 = AtomicU32::new(1);
    let url = web_url(url)?;
    let label = format!("{BROWSER_PREFIX}{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let title = if title.trim().is_empty() {
        url.host_str().unwrap_or("Nest").to_owned()
    } else {
        title.to_owned()
    };
    let browser = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(url))
        .title(title)
        .inner_size(1100.0, 780.0)
        // Shown by activate below, with a user time GNOME accepts.
        .visible(false)
        // A page there may go anywhere on the web, but never to the app's own pages.
        .on_navigation(|url| matches!(url.scheme(), "http" | "https" | "about" | "blob" | "data"))
        .build()
        .map_err(|error| format!("Could not open a browser window: {error}"))?;
    crate::platform::close_on_ctrl_w(&browser);
    // In front and focused: asked for without a user time, GNOME stacks a new window under
    // the focused one, here behind Nest's own window, where it seems never to open.
    crate::platform::activate(&browser);
    Ok(label)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gtk_follows_the_display_scale_changed_while_nest_runs() {
        // Started at 2x, the display now at 1x, and the other way.
        assert_eq!(new_gtk_scale(2.0, Some((1.0, false))), Some(1));
        assert_eq!(new_gtk_scale(1.0, Some((2.0, false))), Some(2));
        // Unchanged, unknown, or the compositor scales X11 windows itself.
        assert_eq!(new_gtk_scale(2.0, Some((2.0, false))), None);
        assert_eq!(new_gtk_scale(2.0, None), None);
        assert_eq!(new_gtk_scale(1.0, Some((1.5, true))), None);
    }

    #[test]
    fn a_window_off_screen_comes_back_onto_the_work_area() {
        // A 1920x1080 monitor whose top bar takes 32 px.
        let area = (0, 32, 1920, 1048);
        // After a 2x to 1x change it sat at x = -506.
        assert_eq!(clamp_into((-506, 100), (1280, 820), area), (0, 100));
        assert_eq!(clamp_into((1500, 900), (1280, 820), area), (640, 260));
        assert_eq!(clamp_into((300, 0), (1280, 820), area), (300, 32));
        // Already on screen: left where it is.
        assert_eq!(clamp_into((100, 200), (1280, 820), area), (100, 200));
        // Bigger than the area: its top left.
        assert_eq!(clamp_into((-50, -50), (2560, 1640), area), (0, 32));
        // A second monitor to the right.
        assert_eq!(
            clamp_into((5000, 40), (1280, 820), (1920, 0, 2560, 1440)),
            (3200, 40)
        );
    }

    fn screen(frame: (i32, i32, i32, i32), bar: i32) -> Screen {
        let (x, y, width, height) = frame;
        Screen {
            frame: Area {
                x,
                y,
                width,
                height,
            },
            work: Area {
                x,
                y: y + bar,
                width,
                height: height - bar,
            },
        }
    }

    // Regression (B176.1, the first outside tester): the pill went to the primary monitor,
    // or with none to whichever it was on, so it showed on a monitor Nest was not on.
    #[test]
    fn the_pill_lives_on_the_monitor_under_the_main_window_s_middle() {
        let left = screen((0, 0, 1920, 1080), 32);
        let right = screen((1920, 0, 2560, 1440), 0);
        let both = [left, right];
        let size = tauri::PhysicalSize::new(1280, 820);
        assert_eq!(screen_at(middle_of((100, 100), size), &both), Some(left));
        assert_eq!(screen_at(middle_of((2400, 300), size), &both), Some(right));
        // Across the edge: the side its middle is on.
        assert_eq!(screen_at(middle_of((1200, 100), size), &both), Some(left));
        assert_eq!(screen_at(middle_of((1400, 100), size), &both), Some(right));
        // Its middle off every monitor: the nearest.
        assert_eq!(screen_at(middle_of((-900, 100), size), &both), Some(left));
        assert_eq!(screen_at(middle_of((2400, 1300), size), &both), Some(right));
        assert_eq!(screen_at((0.0, 0.0), &[]), None);

        // Two 4K monitors at 2x, the window on the right half of the left one: asked in
        // GTK's units, this point is past the left monitor.
        let left = screen((0, 0, 3840, 2160), 64);
        let right = screen((3840, 0, 3840, 2160), 64);
        let size = tauri::PhysicalSize::new(1600, 1200);
        assert_eq!(
            screen_at(middle_of((2000, 400), size), &[left, right]),
            Some(left)
        );
    }

    // Regression (B176.1, the first outside tester): the pill hung from the monitor's very
    // top, behind a top bar.
    #[test]
    fn the_pill_hangs_from_the_top_of_the_work_area() {
        // A top bar: centred on the monitor, below the bar.
        let strip = pill_strip(screen((1920, 200, 2560, 1440), 48));
        assert_eq!((strip.x, strip.y, strip.width), (1920, 248, 2560));
        // A dock on the left takes work area but not the pill's centre.
        let docked = Screen {
            frame: Area {
                x: 0,
                y: 0,
                width: 1920,
                height: 1080,
            },
            work: Area {
                x: 70,
                y: 0,
                width: 1850,
                height: 1080,
            },
        };
        let strip = pill_strip(docked);
        assert_eq!((strip.x, strip.y, strip.width), (0, 0, 1920));
    }

    #[test]
    fn the_pill_window_is_never_shorter_than_what_takes_clicks() {
        let open = PILL_SIZE.with(Some(420.0), Some(150.0), Some(150.0));
        assert_eq!(open.room, 150.0);
        // Easing closed: the shape is the strip at once, the window keeps its height.
        let closing = open.with(Some(176.0), Some(34.0), Some(150.0));
        assert_eq!((closing.height, closing.room), (34.0, 150.0));
        // A room below the shape is raised to it.
        assert_eq!(closing.with(None, Some(90.0), Some(40.0)).room, 90.0);
        // A new height without a room makes the window as tall as the shape.
        assert_eq!(closing.with(None, Some(60.0), None).room, 60.0);
        // Only showing it keeps what it had.
        assert_eq!(closing.with(None, None, None), closing);
    }

    #[test]
    fn the_pointer_is_found_in_the_pill_window_in_its_own_px() {
        // A 420 by 34 window at (750, 32) at 1x, and 840 by 68 at (1500, 64) at 2x.
        assert_eq!(
            pointer_in((960.0, 49.0), (750, 32), (420, 34), 1.0),
            Some((210.0, 17.0))
        );
        assert_eq!(
            pointer_in((1920.0, 98.0), (1500, 64), (840, 68), 2.0),
            Some((210.0, 17.0))
        );
        // Beside it and below it.
        assert_eq!(pointer_in((749.0, 49.0), (750, 32), (420, 34), 1.0), None);
        assert_eq!(pointer_in((960.0, 66.0), (750, 32), (420, 34), 1.0), None);
    }

    // Regression (B157, Ubuntu 26.04): voice input never started in the AppImage. It sends
    // GStreamer to its own plugin folder, which was empty, so WebKit found no microphone
    // ("no device was found amongst 0 devices").
    #[test]
    fn the_appimage_carries_the_plugins_webkit_records_with() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(
            config["bundle"]["linux"]["appimage"]["bundleMediaFramework"],
            serde_json::Value::Bool(true)
        );
        let image = include_str!("../../docker/Dockerfile");
        for plugins in ["gstreamer1.0-plugins-good", "gstreamer1.0-pulseaudio"] {
            assert!(
                image.contains(plugins),
                "{plugins} is not in the build image"
            );
        }
    }

    #[test]
    fn only_nest_s_own_page_gets_the_microphone_and_nothing_else() {
        let app = "tauri://localhost/desktop.html";
        assert!(microphone_allowed(app, None, true, false));
        assert!(!microphone_allowed(app, None, true, true));
        assert!(!microphone_allowed(app, None, false, true));
        assert!(!microphone_allowed(
            "https://example.com/",
            None,
            true,
            false
        ));
        assert!(!microphone_allowed("", None, true, false));
    }

    // Regression (B159 R09): an artifact's script set location.href to a web page or a
    // local server, and each try opened the system browser or a Nest window, with no click
    // and no "Open link?" question.
    #[test]
    fn a_frame_going_outside_the_app_is_stopped_and_opens_nothing() {
        let url = |text: &str| text.parse::<Url>().unwrap();
        for outside in [
            "https://evil.example/?d=1",
            "mailto:me@example.com",
            "http://127.0.0.1:8765/",
            "http://localhost:5173/",
            "file:///etc/passwd",
        ] {
            assert!(!navigation_allowed(&url(outside), None), "{outside}");
        }
        for inside in [
            "tauri://localhost/desktop.html",
            "about:blank",
            &format!("{}://localhost/a/page.html", artifact::SCHEME),
        ] {
            assert!(navigation_allowed(&url(inside), None), "{inside}");
        }
    }

    #[test]
    fn only_the_bundled_ui_counts_as_the_app() {
        let url = |text: &str| text.parse::<Url>().unwrap();
        assert!(is_app_url(&url("tauri://localhost/pill.html"), None));
        assert!(is_app_url(
            &url("http://tauri.localhost/desktop.html"),
            None
        ));
        assert!(!is_app_url(&url("https://example.com/"), None));
        assert!(!is_app_url(&url("http://127.0.0.1:8765/"), None));
        assert!(!is_app_url(
            &url("http://localhost:5173/desktop.html"),
            None
        ));

        let dev = url("http://localhost:5173");
        assert!(is_app_url(
            &url("http://localhost:5173/desktop.html"),
            Some(&dev)
        ));
        assert!(!is_app_url(&url("http://localhost:5174/"), Some(&dev)));
    }
}
