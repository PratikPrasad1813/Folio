//! Folio AI on this computer.
//!
//! Folio AI and Folio AI Lite are language models that run on this computer, so nothing a person writes to them
//! leaves it. This module downloads the files they are made of (checking every file against its fingerprint),
//! starts and stops the small engine that runs them, and reports progress in plain words. The web part of Folio
//! talks to the engine through the commands at the bottom of this file.

pub mod device;
pub mod engine;
pub mod files;
pub mod manifest;
pub mod pdf;

use std::{
  fs,
  path::{Path, PathBuf},
  sync::{
    Arc, Mutex, MutexGuard,
    atomic::{AtomicBool, Ordering},
  },
  time::{Duration, Instant},
};

use manifest::{Manifest, Model};
use serde::Serialize;

/// The engine is stopped after this long without being asked for, so a model does not keep using memory all day.
const IDLE_STOP: Duration = Duration::from_secs(15 * 60);
const IDLE_CHECK_EVERY: Duration = Duration::from_secs(20);
/// Free space kept on top of the downloads, for unpacking and for the person's own use.
const SPACE_MARGIN_BYTES: u64 = 512 * 1024 * 1024;
const GIB: f64 = 1024.0 * 1024.0 * 1024.0;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
  mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn label_for(model_id: &str) -> &str {
  match model_id {
    "folio-ai" => "Folio AI",
    "folio-ai-lite" => "Folio AI Lite",
    other => other,
  }
}

// ---------------------------------------------------------------- state

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
  /// "idle", "downloading", "checking", "unpacking", "done", "error" or "cancelled".
  pub stage: String,
  pub model_id: Option<String>,
  /// What is being fetched right now: "engine" or a model file name.
  pub item: String,
  pub done_bytes: u64,
  pub total_bytes: u64,
  /// For "error" (and "cancelled"): what happened, in plain words.
  pub message: Option<String>,
}

impl Progress {
  fn idle() -> Progress {
    Progress { stage: "idle".into(), model_id: None, item: String::new(), done_bytes: 0, total_bytes: 0, message: None }
  }
}

struct Inner {
  progress: Progress,
  cancel: Arc<AtomicBool>,
  installing: bool,
  running: Option<engine::Running>,
  last_used: Instant,
  generation: u64,
}

pub struct Shared {
  inner: Mutex<Inner>,
  /// Only one start at a time: a second caller waits and then finds the engine already running.
  start_gate: Mutex<()>,
  start_cancel: AtomicBool,
  idle_stop: Duration,
  idle_check_every: Duration,
}

impl Shared {
  pub fn new() -> Shared {
    Shared::with_timing(IDLE_STOP, IDLE_CHECK_EVERY)
  }

  pub fn with_timing(idle_stop: Duration, idle_check_every: Duration) -> Shared {
    Shared {
      inner: Mutex::new(Inner { progress: Progress::idle(), cancel: Arc::new(AtomicBool::new(false)), installing: false, running: None, last_used: Instant::now(), generation: 0 }),
      start_gate: Mutex::new(()),
      start_cancel: AtomicBool::new(false),
      idle_stop,
      idle_check_every,
    }
  }
}

impl Default for Shared {
  fn default() -> Self {
    Shared::new()
  }
}

/// What the commands need to know about this installation of Folio.
#[derive(Clone)]
pub struct Context {
  /// Folio AI's own folder (inside Folio's data folder). Everything Folio AI stores lives here.
  pub root: PathBuf,
  pub manifest: Manifest,
  pub platform: Option<String>,
}

impl Context {
  fn engine_folder(&self) -> PathBuf {
    self.root.join("engine")
  }

  fn engine_dir(&self) -> PathBuf {
    self.engine_folder().join(&self.manifest.engine.release)
  }

  fn model_dir(&self, model_id: &str) -> PathBuf {
    self.root.join("models").join(model_id)
  }

  fn downloads_dir(&self) -> PathBuf {
    self.root.join("downloads")
  }

  fn build(&self) -> Option<&manifest::Build> {
    self.platform.as_deref().and_then(|platform| self.manifest.build_for(platform))
  }

  /// The engine can only be fetched when its release name is a plain name and its build entry is complete.
  fn engine_ready(&self) -> bool {
    manifest::safe_file_name(&self.manifest.engine.release) && self.build().is_some_and(manifest::Build::ready)
  }

  fn program_name() -> &'static str {
    if cfg!(windows) { "llama-server.exe" } else { "llama-server" }
  }

  /// The engine program, when the engine is installed and was checked.
  fn engine_program(&self) -> Option<PathBuf> {
    let build = self.build()?;
    if !self.engine_ready() {
      return None;
    }
    let dir = self.engine_dir();
    if fs::read_to_string(dir.join("verified.txt")).ok()?.trim() != build.sha256 {
      return None;
    }
    files::find_file(&dir, Context::program_name())
  }

  fn model_marker(model: &Model) -> String {
    model.files.iter().map(|file| format!("{} {} {}", file.name, file.sha256, file.size)).collect::<Vec<_>>().join("\n")
  }

  fn model_installed(&self, model: &Model) -> bool {
    if !model.ready() {
      return false;
    }
    let dir = self.model_dir(&model.id);
    let Ok(marker) = fs::read_to_string(dir.join("verified.txt")) else { return false };
    marker.trim() == Context::model_marker(model) && model.files.iter().all(|file| fs::metadata(dir.join(&file.name)).map(|meta| meta.len() == file.size).unwrap_or(false))
  }
}

// ---------------------------------------------------------------- status

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
  pub id: String,
  pub label: String,
  pub installed: bool,
  /// False while this version of Folio does not yet know the exact files for this computer.
  pub ready: bool,
  pub vision: bool,
  pub context_size: u32,
  pub min_ram_gb: f64,
  /// The size of everything that still has to be downloaded for this model (the engine too, when it is missing).
  pub download_bytes: u64,
  /// Set when this computer is probably too small for the model, with the reason in plain words.
  pub too_small: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
  pub device: device::DeviceInfo,
  /// False when there is no on-device engine for this kind of computer.
  pub supported: bool,
  pub engine_installed: bool,
  pub installing: bool,
  pub running_model: Option<String>,
  pub models: Vec<ModelStatus>,
}

pub fn status(shared: &Shared, ctx: &Context) -> Status {
  let device = device::read(&ctx.root);
  let engine_installed = ctx.engine_program().is_some();
  let build_size = ctx.build().map(|build| build.size).unwrap_or(0);
  let models = ctx
    .manifest
    .models
    .iter()
    .map(|model| {
      let installed = ctx.model_installed(model);
      let ready = ctx.engine_ready() && model.ready();
      let download_bytes = if installed { 0 } else { model.total_bytes() } + if engine_installed { 0 } else { build_size };
      ModelStatus {
        id: model.id.clone(),
        label: label_for(&model.id).to_string(),
        installed,
        ready,
        vision: model.vision,
        context_size: model.context_size,
        min_ram_gb: model.min_ram_gb,
        download_bytes,
        too_small: device::too_small_reason(&device, label_for(&model.id), model.min_ram_gb),
      }
    })
    .collect();
  let mut inner = lock(&shared.inner);
  let alive = inner.running.as_mut().map(|running| (engine::alive(&mut running.child), running.model_id.clone()));
  let running_model = match alive {
    Some((true, id)) => Some(id),
    Some((false, _)) => {
      inner.running = None;
      None
    }
    None => None,
  };
  Status { supported: device.platform.is_some() && ctx.platform.is_some(), device, engine_installed, installing: inner.installing, running_model, models }
}

pub fn progress(shared: &Shared) -> Progress {
  lock(&shared.inner).progress.clone()
}

fn set_progress(shared: &Shared, stage: &str, model_id: &str, item: &str, done: u64, total: u64, message: Option<String>) {
  lock(&shared.inner).progress = Progress { stage: stage.into(), model_id: Some(model_id.into()), item: item.into(), done_bytes: done, total_bytes: total, message };
}

// ---------------------------------------------------------------- installing

pub fn space_message(needed: u64, free: u64) -> String {
  format!(
    "Folio AI needs about {:.1} GB of free space and this computer has {:.1} GB. Free some space and try again; nothing has been downloaded.",
    needed as f64 / GIB,
    free as f64 / GIB
  )
}

/// How much free space an install needs: the downloads, room to unpack the engine, and a margin.
pub fn space_needed(download_bytes: u64, engine_bytes_pending: u64) -> u64 {
  download_bytes + engine_bytes_pending * 2 + SPACE_MARGIN_BYTES
}

fn pending_bytes(ctx: &Context, model: &Model) -> (u64, u64) {
  let engine = if ctx.engine_program().is_some() { 0 } else { ctx.build().map(|build| build.size).unwrap_or(0) };
  let model_bytes = if ctx.model_installed(model) { 0 } else { model.total_bytes() };
  (engine, model_bytes)
}

/// Starts downloading (and checking) everything `model_id` needs. Returns at once; follow it with `progress`.
pub fn install(shared: &Arc<Shared>, ctx: &Context, model_id: &str) -> Result<(), String> {
  let model = ctx.manifest.model(model_id).ok_or("Folio does not know this model.")?.clone();
  if ctx.platform.is_none() {
    return Err("Folio AI cannot run on this kind of computer yet.".into());
  }
  if !ctx.engine_ready() || !model.ready() {
    return Err("The Folio AI files are not available in this version of Folio yet. A newer version of Folio will have them.".into());
  }
  let (engine_bytes, model_bytes) = pending_bytes(ctx, &model);
  if let Some(free) = device::free_space(&ctx.root) {
    let needed = space_needed(engine_bytes + model_bytes, engine_bytes);
    if free < needed && engine_bytes + model_bytes > 0 {
      return Err(space_message(needed, free));
    }
  }
  let cancel = {
    let mut inner = lock(&shared.inner);
    if inner.installing {
      return Err("Folio AI is already being downloaded.".into());
    }
    inner.installing = true;
    inner.cancel = Arc::new(AtomicBool::new(false));
    inner.progress = Progress { stage: "downloading".into(), model_id: Some(model_id.into()), item: String::new(), done_bytes: 0, total_bytes: engine_bytes + model_bytes, message: None };
    inner.cancel.clone()
  };
  let shared = shared.clone();
  let ctx = ctx.clone();
  let model_id = model_id.to_string();
  let spawned = std::thread::Builder::new().name("folio-ai-install".into()).spawn({
    let shared = shared.clone();
    move || {
      let finish = InstallGuard { shared: &shared, model_id: &model_id };
      let result = install_job(&shared, &ctx, &model_id, &cancel);
      match result {
        Ok(()) => set_progress(&shared, "done", &model_id, "", 0, 0, None),
        Err(files::FetchError::Cancelled) => set_progress(&shared, "cancelled", &model_id, "", 0, 0, Some("The download was stopped. What has arrived is kept, so it carries on where it stopped.".into())),
        Err(files::FetchError::Message(text)) => set_progress(&shared, "error", &model_id, "", 0, 0, Some(text)),
      }
      drop(finish);
    }
  });
  if spawned.is_err() {
    lock(&shared.inner).installing = false;
    return Err("Folio could not start the download on this computer.".into());
  }
  Ok(())
}

/// Makes sure the install flag is cleared (and a message is left) even if the install thread fails unexpectedly.
struct InstallGuard<'a> {
  shared: &'a Shared,
  model_id: &'a str,
}

impl Drop for InstallGuard<'_> {
  fn drop(&mut self) {
    let mut inner = lock(&self.shared.inner);
    inner.installing = false;
    if matches!(inner.progress.stage.as_str(), "downloading" | "checking" | "unpacking") {
      inner.progress = Progress {
        stage: "error".into(),
        model_id: Some(self.model_id.into()),
        item: String::new(),
        done_bytes: 0,
        total_bytes: 0,
        message: Some("The download stopped unexpectedly. Press Download to carry on where it stopped.".into()),
      };
    }
  }
}

pub fn install_job(shared: &Shared, ctx: &Context, model_id: &str, cancel: &AtomicBool) -> Result<(), files::FetchError> {
  let message = |text: &str| files::FetchError::Message(text.to_string());
  let model = ctx.manifest.model(model_id).ok_or_else(|| message("Folio does not know this model."))?;
  let build = ctx.build().ok_or_else(|| message("Folio AI cannot run on this kind of computer yet."))?;
  let (engine_bytes, model_bytes) = pending_bytes(ctx, model);
  let total = engine_bytes + model_bytes;
  let mut base = 0u64;
  let io = |error: std::io::Error, doing: &str| files::FetchError::Message(files::describe_io(&error, doing));

  if engine_bytes > 0 {
    let archive = ctx.downloads_dir().join(format!("engine.{}", build.archive));
    files::download(&build.url, &archive, &build.sha256, build.size, cancel, &mut |event| match event {
      files::Event::Received(count) => set_progress(shared, "downloading", model_id, "engine", base + count, total, None),
      files::Event::Checking => set_progress(shared, "checking", model_id, "engine", base + build.size, total, None),
    })?;
    base += build.size;
    set_progress(shared, "unpacking", model_id, "engine", base, total, None);
    let target = ctx.engine_dir();
    let staging = ctx.engine_folder().join(format!("{}.new", ctx.manifest.engine.release));
    let _ = fs::remove_dir_all(&staging);
    files::extract(&archive, &build.archive, &staging).map_err(files::FetchError::Message)?;
    let Some(program) = files::find_file(&staging, Context::program_name()) else {
      let _ = fs::remove_dir_all(&staging);
      return Err(message("The on-device engine download did not contain the program Folio expected. Try again later; a newer version of Folio may be needed."));
    };
    files::make_runnable(&program);
    let _ = fs::remove_dir_all(&target);
    fs::rename(&staging, &target).map_err(|error| io(error, "put the on-device engine in place"))?;
    fs::write(target.join("verified.txt"), &build.sha256).map_err(|error| io(error, "finish setting up the on-device engine"))?;
    let _ = fs::remove_file(&archive);
    // Engines of earlier releases are not needed any more.
    if let Ok(entries) = fs::read_dir(ctx.engine_folder()) {
      for entry in entries.flatten() {
        if entry.path() != target {
          let _ = fs::remove_dir_all(entry.path());
        }
      }
    }
  }

  if model_bytes > 0 {
    let dir = ctx.model_dir(model_id);
    // A marker from an earlier install no longer counts while files are being fetched.
    let _ = fs::remove_file(dir.join("verified.txt"));
    for file in &model.files {
      files::download(&file.url, &dir.join(&file.name), &file.sha256, file.size, cancel, &mut |event| match event {
        files::Event::Received(count) => set_progress(shared, "downloading", model_id, &file.name, base + count, total, None),
        files::Event::Checking => set_progress(shared, "checking", model_id, &file.name, base + file.size, total, None),
      })?;
      base += file.size;
    }
    fs::write(dir.join("verified.txt"), Context::model_marker(model)).map_err(|error| io(error, "finish setting up the model"))?;
  }
  let _ = fs::remove_dir_all(ctx.downloads_dir());
  Ok(())
}

pub fn cancel(shared: &Shared) {
  let inner = lock(&shared.inner);
  if inner.installing {
    inner.cancel.store(true, Ordering::Relaxed);
  }
}

// ---------------------------------------------------------------- removing

/// Removes one model (and the engine when no model is left), or everything when `model_id` is None.
pub fn remove(shared: &Shared, ctx: &Context, model_id: Option<&str>) -> Result<(), String> {
  if lock(&shared.inner).installing {
    return Err("Folio AI is being downloaded. Stop the download first, then remove it.".into());
  }
  stop(shared);
  let failed = |error: std::io::Error| files::describe_io(&error, "remove Folio AI's files");
  let remove_dir = |path: &Path| match fs::remove_dir_all(path) {
    Ok(()) => Ok(()),
    Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
    Err(error) => Err(failed(error)),
  };
  match model_id {
    Some(id) => {
      let model = ctx.manifest.model(id).ok_or("Folio does not know this model.")?;
      remove_dir(&ctx.model_dir(&model.id))?;
      if !ctx.manifest.models.iter().any(|other| ctx.model_installed(other)) {
        remove_dir(&ctx.engine_folder())?;
        remove_dir(&ctx.downloads_dir())?;
      }
    }
    None => {
      // Only ever Folio AI's own folder.
      if ctx.root.file_name().is_none_or(|name| name != "folio-ai") {
        return Err("Folio will not remove this folder because it is not Folio AI's own.".into());
      }
      remove_dir(&ctx.root)?;
    }
  }
  let mut inner = lock(&shared.inner);
  inner.progress = Progress::idle();
  Ok(())
}

// ---------------------------------------------------------------- running

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StartInfo {
  /// The address the engine answers on, ending in "/v1".
  pub base_url: String,
  /// The password for this run of the engine.
  pub api_key: String,
  pub model: String,
}

fn info_for(running: &engine::Running) -> StartInfo {
  StartInfo { base_url: format!("http://127.0.0.1:{}/v1", running.port), api_key: running.api_key.clone(), model: running.model_id.clone() }
}

/// Makes sure the engine is running `model_id` and returns how to reach it. Cheap when it is already running.
pub fn start(shared: &Arc<Shared>, ctx: &Context, model_id: &str) -> Result<StartInfo, String> {
  let _gate = lock(&shared.start_gate);
  shared.start_cancel.store(false, Ordering::Relaxed);
  {
    let mut inner = lock(&shared.inner);
    if inner.installing {
      return Err("Folio AI is still being downloaded. Wait for it to finish.".into());
    }
    inner.last_used = Instant::now();
    if let Some(running) = inner.running.as_mut()
      && running.model_id == model_id
      && engine::alive(&mut running.child)
    {
      return Ok(info_for(running));
    }
    if let Some(mut other) = inner.running.take() {
      engine::stop_child(&mut other.child);
    }
  }
  let model = ctx.manifest.model(model_id).ok_or("Folio does not know this model.")?;
  let program = ctx.engine_program();
  if program.is_none() || !ctx.model_installed(model) {
    return Err(format!("{} is not downloaded yet. Download it in Folio AI settings first.", label_for(model_id)));
  }
  let program = program.unwrap_or_default();
  engine::kill_stale(&ctx.engine_folder());
  let dir = ctx.model_dir(model_id);
  let model_file = model.files.iter().find(|file| file.role == "model").ok_or("This model has no model file.")?;
  let mmproj = model.files.iter().find(|file| file.role == "mmproj").map(|file| dir.join(&file.name));
  let model_path = dir.join(&model_file.name);
  engine::make_folder(&ctx.root)?;
  let log = engine::engine_log_path(&ctx.root);
  let plan = engine::LaunchPlan {
    binary: &program,
    model_path: &model_path,
    mmproj_path: mmproj.as_deref(),
    context_size: model.context_size,
    threads: device::threads_for(device::read(&ctx.root).cpu_cores),
    extra_args: &ctx.manifest.engine.args,
    log: &log,
  };
  let (child, port, api_key) = engine::launch(&plan, engine::STARTUP_LIMIT, &shared.start_cancel)?;
  let generation = {
    let mut inner = lock(&shared.inner);
    inner.generation += 1;
    inner.last_used = Instant::now();
    let generation = inner.generation;
    inner.running = Some(engine::Running { child, port, api_key, model_id: model_id.to_string(), generation });
    generation
  };
  watch_idle(shared.clone(), generation);
  let inner = lock(&shared.inner);
  inner.running.as_ref().map(info_for).ok_or_else(|| "Folio AI stopped right after starting. Try again.".to_string())
}

fn watch_idle(shared: Arc<Shared>, generation: u64) {
  let _ = std::thread::Builder::new().name("folio-ai-idle".into()).spawn(move || {
    loop {
      std::thread::sleep(shared.idle_check_every);
      let mut inner = lock(&shared.inner);
      let idle_for = inner.last_used.elapsed();
      match inner.running.as_mut() {
        Some(running) if running.generation == generation => {
          if !engine::alive(&mut running.child) {
            inner.running = None;
            return;
          }
          if idle_for > shared.idle_stop
            && let Some(mut running) = inner.running.take()
          {
            engine::stop_child(&mut running.child);
            return;
          }
        }
        _ => return,
      }
    }
  });
}

/// Stops the engine if it is running.
pub fn stop(shared: &Shared) {
  shared.start_cancel.store(true, Ordering::Relaxed);
  let running = lock(&shared.inner).running.take();
  if let Some(mut running) = running {
    engine::stop_child(&mut running.child);
  }
}

/// Called when Folio closes.
pub fn shutdown(shared: &Shared) {
  stop(shared);
}

// ---------------------------------------------------------------- commands (called by the web part of Folio)

#[cfg(desktop)]
pub use commands::*;

#[cfg(desktop)]
mod commands {
  use super::*;
  use tauri::{AppHandle, Manager, State};

  /// Folio's shared state for Folio AI.
  #[derive(Default)]
  pub struct OnDeviceState(pub Arc<Shared>);

  fn context(app: &AppHandle) -> Result<Context, String> {
    let root = app.path().app_local_data_dir().map_err(|_| "Folio could not find its data folder on this computer.".to_string())?.join("folio-ai");
    Ok(Context { root, manifest: Manifest::bundled()?, platform: manifest::current_platform().map(str::to_string) })
  }

  async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|_| "Folio AI stopped unexpectedly. Try again.".to_string())?
  }

  #[tauri::command]
  pub async fn ondevice_status(app: AppHandle, state: State<'_, OnDeviceState>) -> Result<Status, String> {
    let shared = state.0.clone();
    let ctx = context(&app)?;
    blocking(move || Ok(status(&shared, &ctx))).await
  }

  #[tauri::command]
  pub async fn ondevice_install(app: AppHandle, state: State<'_, OnDeviceState>, model_id: String) -> Result<(), String> {
    let shared = state.0.clone();
    let ctx = context(&app)?;
    blocking(move || install(&shared, &ctx, &model_id)).await
  }

  #[tauri::command]
  pub async fn ondevice_progress(state: State<'_, OnDeviceState>) -> Result<Progress, String> {
    Ok(progress(&state.0))
  }

  #[tauri::command]
  pub async fn ondevice_cancel(state: State<'_, OnDeviceState>) -> Result<(), String> {
    cancel(&state.0);
    Ok(())
  }

  #[tauri::command]
  pub async fn ondevice_remove(app: AppHandle, state: State<'_, OnDeviceState>, model_id: Option<String>) -> Result<(), String> {
    let shared = state.0.clone();
    let ctx = context(&app)?;
    blocking(move || remove(&shared, &ctx, model_id.as_deref())).await
  }

  #[tauri::command]
  pub async fn ondevice_start(app: AppHandle, state: State<'_, OnDeviceState>, model_id: String) -> Result<StartInfo, String> {
    let shared = state.0.clone();
    let ctx = context(&app)?;
    blocking(move || start(&shared, &ctx, &model_id)).await
  }

  #[tauri::command]
  pub async fn ondevice_stop(state: State<'_, OnDeviceState>) -> Result<(), String> {
    let shared = state.0.clone();
    blocking(move || {
      stop(&shared);
      Ok(())
    })
    .await
  }

  /// The words of a PDF, for a model that cannot open PDF files. `data` is the file, as base64.
  #[tauri::command]
  pub async fn ondevice_pdf_text(data: String) -> Result<pdf::PdfText, String> {
    use base64::Engine;
    blocking(move || {
      if data.len() > pdf::MAX_PDF_BYTES * 4 / 3 + 8 {
        return Err(format!("This PDF is too large. Folio can read PDF files up to {} MB.", pdf::MAX_PDF_BYTES / (1024 * 1024)));
      }
      let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).map_err(|_| "This PDF could not be read. Attach it again.".to_string())?;
      pdf::extract(bytes)
    })
    .await
  }

  /// Stops the engine when Folio closes.
  pub fn shutdown_app(app: &AppHandle) {
    if let Some(state) = app.try_state::<OnDeviceState>() {
      shutdown(&state.0);
    }
  }
}

#[cfg(all(test, unix))]
mod tests {
  use super::*;
  use engine::tests::{FAKE_SERVER, temp};
  use files::tests::{fingerprint, serve};
  use std::io::Write;

  struct Fixture {
    ctx: Context,
    shared: Arc<Shared>,
  }

  fn engine_archive() -> Vec<u8> {
    let mut data = Vec::new();
    {
      let gz = flate2::write::GzEncoder::new(&mut data, flate2::Compression::fast());
      let mut builder = tar::Builder::new(gz);
      let mut header = tar::Header::new_gnu();
      header.set_size(FAKE_SERVER.len() as u64);
      header.set_mode(0o755);
      header.set_cksum();
      builder.append_data(&mut header, "llama-b1/llama-server", FAKE_SERVER.as_bytes()).unwrap();
      builder.into_inner().unwrap().finish().unwrap().flush().unwrap();
    }
    data
  }

  fn fixture(name: &str, tamper_engine_hash: bool) -> Fixture {
    let archive = engine_archive();
    let model = files::tests::bytes(300_000);
    let engine_server = serve(archive.clone(), None, false);
    let model_server = serve(model.clone(), None, false);
    let engine_sha = if tamper_engine_hash { fingerprint(b"something else") } else { fingerprint(&archive) };
    let text = format!(
      r#"{{ "version": 1, "engine": {{ "release": "b1", "args": [], "builds": [
        {{ "platform": "linux-x64", "url": "{}/engine", "sha256": "{}", "size": {}, "archive": "tar.gz" }} ] }},
        "models": [ {{ "id": "folio-ai-lite", "contextSize": 4096, "vision": false, "minRamGb": 1, "files": [
          {{ "name": "model.gguf", "role": "model", "url": "{}/model", "sha256": "{}", "size": {} }} ] }} ] }}"#,
      engine_server.address,
      engine_sha,
      archive.len(),
      model_server.address,
      fingerprint(&model),
      model.len()
    );
    let manifest = Manifest::parse(&text).unwrap();
    let root = temp(name).join("folio-ai");
    // the servers stay up for the whole test
    std::mem::forget(engine_server);
    std::mem::forget(model_server);
    Fixture { ctx: Context { root, manifest, platform: Some("linux-x64".into()) }, shared: Arc::new(Shared::with_timing(Duration::from_secs(600), Duration::from_millis(100))) }
  }

  fn wait_for_end(shared: &Shared) -> Progress {
    let started = Instant::now();
    loop {
      let current = progress(shared);
      if matches!(current.stage.as_str(), "done" | "error" | "cancelled") {
        return current;
      }
      assert!(started.elapsed() < Duration::from_secs(60), "the install did not finish: {current:?}");
      std::thread::sleep(Duration::from_millis(50));
    }
  }

  fn installed(name: &str) -> Fixture {
    let fixture = fixture(name, false);
    install(&fixture.shared, &fixture.ctx, "folio-ai-lite").expect("the install starts");
    let end = wait_for_end(&fixture.shared);
    assert_eq!(end.stage, "done", "{end:?}");
    fixture
  }

  #[test]
  fn the_bundled_list_is_not_ready_and_says_so() {
    let ctx = Context { root: temp("bundled").join("folio-ai"), manifest: Manifest::bundled().unwrap(), platform: Some("linux-x64".into()) };
    let shared = Arc::new(Shared::new());
    let Err(text) = install(&shared, &ctx, "folio-ai") else { panic!("the placeholder list must be refused") };
    assert!(text.contains("not available in this version of Folio yet"), "{text}");
    let report = status(&shared, &ctx);
    assert!(report.models.iter().all(|model| !model.ready && !model.installed));
    let Err(text) = start(&shared, &ctx, "folio-ai") else { panic!("nothing to start") };
    assert!(text.contains("not downloaded yet"), "{text}");
    assert!(install(&shared, &ctx, "unknown-model").is_err());
  }

  #[test]
  fn space_is_checked_before_anything_is_downloaded() {
    assert_eq!(space_needed(1000, 100), 1000 + 200 + SPACE_MARGIN_BYTES);
    let text = space_message(4 * 1024 * 1024 * 1024, 1024 * 1024 * 1024);
    assert!(text.contains("4.0 GB") && text.contains("1.0 GB") && text.contains("nothing has been downloaded"), "{text}");
  }

  #[test]
  fn a_full_install_start_stop_and_remove() {
    let fixture = fixture("full", false);
    let Fixture { ctx, shared } = &fixture;
    let before = status(shared, ctx);
    assert!(before.models[0].ready && !before.models[0].installed && before.models[0].download_bytes > 300_000);
    install(shared, ctx, "folio-ai-lite").expect("the install starts");
    assert!(install(shared, ctx, "folio-ai-lite").is_err() || progress(shared).stage != "idle", "a second install is refused or already under way");
    let end = wait_for_end(shared);
    assert_eq!(end.stage, "done", "{end:?}");
    let report = status(shared, ctx);
    assert!(report.engine_installed && report.models[0].installed && !report.installing, "{report:?}");
    assert_eq!(report.models[0].download_bytes, 0);

    let info = start(shared, ctx, "folio-ai-lite").expect("starts");
    assert!(info.base_url.starts_with("http://127.0.0.1:") && info.base_url.ends_with("/v1"));
    let again = start(shared, ctx, "folio-ai-lite").expect("starting twice is cheap");
    assert_eq!(info, again, "the engine already running is reused");
    assert_eq!(status(shared, ctx).running_model.as_deref(), Some("folio-ai-lite"));
    let client = reqwest::blocking::Client::builder().no_proxy().build().unwrap();
    let answer = client.post(format!("{}/chat/completions", info.base_url)).bearer_auth(&info.api_key).body("{}").send().unwrap();
    assert_eq!(answer.status().as_u16(), 200);

    stop(shared);
    assert!(status(shared, ctx).running_model.is_none());
    assert!(client.get(info.base_url.replace("/v1", "/health")).send().is_err());

    remove(shared, ctx, Some("folio-ai-lite")).expect("removes");
    let report = status(shared, ctx);
    assert!(!report.engine_installed && !report.models[0].installed);
    assert!(!ctx.root.join("engine").exists() && !ctx.root.join("models").join("folio-ai-lite").exists());
  }

  #[test]
  fn installing_again_when_everything_is_in_place_downloads_nothing() {
    let Fixture { ctx, shared } = installed("again");
    install(&shared, &ctx, "folio-ai-lite").expect("starts");
    assert_eq!(wait_for_end(&shared).stage, "done");
    assert_eq!(status(&shared, &ctx).models[0].download_bytes, 0);
  }

  #[test]
  fn a_damaged_model_file_is_noticed() {
    let Fixture { ctx, shared } = installed("damaged");
    let file = ctx.model_dir("folio-ai-lite").join("model.gguf");
    let mut data = fs::read(&file).unwrap();
    data.truncate(1000);
    fs::write(&file, data).unwrap();
    assert!(!status(&shared, &ctx).models[0].installed, "a changed file no longer counts as installed");
    let Err(text) = start(&shared, &ctx, "folio-ai-lite") else { panic!("must not start from a damaged file") };
    assert!(text.contains("not downloaded yet"), "{text}");
  }

  #[test]
  fn a_tampered_engine_is_refused_and_nothing_is_installed() {
    let Fixture { ctx, shared } = fixture("tamper", true);
    let result = install_job(&shared, &ctx, "folio-ai-lite", &AtomicBool::new(false));
    let Err(files::FetchError::Message(text)) = result else { panic!("expected a refusal") };
    assert!(text.contains("safety check"), "{text}");
    assert!(ctx.engine_program().is_none());
    assert!(!ctx.model_dir("folio-ai-lite").join("model.gguf").exists(), "the model is not fetched after the engine failed");
  }

  #[test]
  fn an_install_can_be_stopped_before_it_starts_downloading() {
    let Fixture { ctx, shared } = fixture("cancel", false);
    let result = install_job(&shared, &ctx, "folio-ai-lite", &AtomicBool::new(true));
    assert_eq!(result, Err(files::FetchError::Cancelled));
  }

  #[test]
  fn removing_is_refused_while_downloading_and_only_touches_folio_ais_folder() {
    let Fixture { ctx, shared } = fixture("remove", false);
    lock(&shared.inner).installing = true;
    assert!(remove(&shared, &ctx, None).unwrap_err().contains("Stop the download first"));
    lock(&shared.inner).installing = false;
    let mut wrong = ctx.clone();
    wrong.root = temp("remove-wrong").join("documents");
    fs::create_dir_all(&wrong.root).unwrap();
    assert!(remove(&shared, &wrong, None).unwrap_err().contains("not Folio AI's own"));
    assert!(wrong.root.exists());
    fs::create_dir_all(&ctx.root).unwrap();
    remove(&shared, &ctx, None).unwrap();
    assert!(!ctx.root.exists());
  }

  #[test]
  fn an_engine_that_is_not_used_for_a_while_is_stopped() {
    let Fixture { ctx, .. } = installed("idle");
    let quick = Arc::new(Shared::with_timing(Duration::from_millis(700), Duration::from_millis(100)));
    start(&quick, &ctx, "folio-ai-lite").unwrap();
    assert!(status(&quick, &ctx).running_model.is_some());
    std::thread::sleep(Duration::from_millis(1800));
    assert!(status(&quick, &ctx).running_model.is_none(), "stopped after the idle time");
  }

  #[test]
  fn an_engine_that_died_is_noticed_and_started_again() {
    let Fixture { ctx, shared } = installed("died");
    let first = start(&shared, &ctx, "folio-ai-lite").unwrap();
    {
      let mut inner = lock(&shared.inner);
      engine::stop_child(&mut inner.running.as_mut().unwrap().child);
    }
    assert!(status(&shared, &ctx).running_model.is_none(), "a stopped engine is not reported as running");
    let second = start(&shared, &ctx, "folio-ai-lite").unwrap();
    assert_ne!(first.api_key, second.api_key, "a new run gets a new password");
    shutdown(&shared);
  }
}
