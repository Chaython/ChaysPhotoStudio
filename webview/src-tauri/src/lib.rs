//! Native file-association delivery and signed update support for the system webview.
use std::{path::PathBuf, sync::Mutex, time::Duration};
use serde::Serialize;
use tauri::{Manager, State};
use tauri_plugin_updater::UpdaterExt;
use url::Url;

const STABLE_UPDATE_ENDPOINT: &str =
    "https://github.com/Chaython/ChaysPhotoStudio/releases/latest/download/tauri-latest.json";
const BETA_UPDATE_ENDPOINT: &str =
    "https://github.com/Chaython/ChaysPhotoStudio/releases/download/beta/tauri-latest.json";

struct LaunchFiles(Mutex<Vec<PathBuf>>);

fn queue_files(store: &LaunchFiles, paths: impl IntoIterator<Item = PathBuf>) {
    if let Ok(mut queue) = store.0.lock() {
        for path in paths {
            if queue.len() >= 16 { break; }
            if path.is_file() && !queue.contains(&path) { queue.push(path); }
        }
    }
}

#[tauri::command]
fn take_associated_files(state: State<'_, LaunchFiles>) -> Vec<(String, Vec<u8>)> {
    let Ok(mut guard) = state.0.lock() else { return Vec::new() };
    let paths = std::mem::take(&mut *guard);
    drop(guard);
    paths.into_iter().filter_map(|path| {
        let name = path.file_name()?.to_str()?.to_string();
        let metadata = std::fs::metadata(&path).ok()?;
        if !metadata.is_file() || metadata.len() > 100 * 1024 * 1024 { return None; }
        let bytes = std::fs::read(&path).ok()?;
        Some((name, bytes))
    }).collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateRuntimeInfo {
    platform: &'static str,
    arch: &'static str,
    appimage: bool,
    updater_supported: bool,
}

/// Tell the renderer which native package/update model is active. Tauri's
/// signed updater can replace NSIS, AppImage and macOS application bundles.
/// A Debian package remains owned by the system package manager.
#[tauri::command]
fn update_runtime_info() -> UpdateRuntimeInfo {
    let platform = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };
    let appimage = std::env::var_os("APPIMAGE").is_some();
    UpdateRuntimeInfo {
        platform,
        arch: std::env::consts::ARCH,
        appimage,
        updater_supported: platform != "linux" || appimage,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateChannelMetadata {
    rid: u32,
    current_version: String,
    version: String,
    date: Option<String>,
    body: Option<String>,
    raw_json: serde_json::Value,
}

/// Check the signed stable or beta manifest explicitly. The plugin's JS
/// `check()` only reads the endpoints baked into tauri.conf.json; this command
/// lets an installed app opt into the rolling beta channel at runtime while
/// still using the plugin's signed download/install commands.
#[tauri::command]
async fn check_update_channel<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    channel: String,
    timeout_ms: Option<u64>,
) -> Result<Option<UpdateChannelMetadata>, String> {
    let endpoint = match channel.as_str() {
        "stable" => STABLE_UPDATE_ENDPOINT,
        "beta" => BETA_UPDATE_ENDPOINT,
        other => return Err(format!("Unknown update channel: {other}")),
    };
    let url = Url::parse(endpoint).map_err(|error| error.to_string())?;
    let mut builder = webview
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|error| error.to_string())?;
    if let Some(timeout_ms) = timeout_ms {
        builder = builder.timeout(Duration::from_millis(timeout_ms));
    }
    let updater = builder.build().map_err(|error| error.to_string())?;
    let update = updater.check().await.map_err(|error| error.to_string())?;
    let Some(update) = update else { return Ok(None) };

    let metadata = UpdateChannelMetadata {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        date: update.date.as_ref().map(|date| date.to_string()),
        body: update.body.clone(),
        raw_json: update.raw_json.clone(),
        rid: webview.resources_table().add(update),
    };
    Ok(Some(metadata))
}

// Only the fixed GitHub Sponsors destination is exposed, not an arbitrary URL.
#[tauri::command]
fn open_sponsors_page() -> Result<(), String> {
    const URL: &str = "https://github.com/sponsors/Chaython";
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut cmd = std::process::Command::new("rundll32.exe");
        cmd.args(["url.dll,FileProtocolHandler", URL]);
        cmd
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut cmd = std::process::Command::new("open");
        cmd.arg(URL);
        cmd
    };
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut command = {
        let mut cmd = std::process::Command::new("xdg-open");
        cmd.arg(URL);
        cmd
    };
    command.spawn().map(|_| ()).map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let launch_files = std::env::args_os().skip(1)
        .map(PathBuf::from).filter(|path| path.is_file())
        .take(16).collect::<Vec<_>>();
    let builder = tauri::Builder::default()
        .manage(LaunchFiles(Mutex::new(launch_files)))
        .invoke_handler(tauri::generate_handler![
            take_associated_files,
            open_sponsors_page,
            update_runtime_info,
            check_update_channel
        ]);
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_window_state::Builder::default().build());
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
        queue_files(&app.state::<LaunchFiles>(), args.into_iter().skip(1).map(PathBuf::from));
        if let Some(window) = app.get_webview_window("main") { let _ = window.set_focus(); }
    }));
    builder.build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                queue_files(&app.state::<LaunchFiles>(), urls.into_iter().filter_map(|u| u.to_file_path().ok()));
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
