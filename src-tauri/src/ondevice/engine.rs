//! Starting and stopping the on-device engine (llama.cpp's "llama-server").
//!
//! The engine is a small program that Folio runs in the background, only on this computer: it listens on a random
//! port of 127.0.0.1 and refuses any request that does not carry a random password made fresh for each start. It is
//! stopped when Folio AI is switched off, after a while of not being used, and when Folio closes.

use std::{
  fs::{self, File},
  io::{Read, Seek, SeekFrom},
  net::TcpListener,
  path::{Path, PathBuf},
  process::{Child, Command, Stdio},
  sync::atomic::{AtomicBool, Ordering},
  time::{Duration, Instant},
};

/// How long a model is given to load before Folio gives up (a big model on a slow disk can take a while).
pub const STARTUP_LIMIT: Duration = Duration::from_secs(240);

const ATTEMPTS: u32 = 3;
const LOG_TAIL_BYTES: u64 = 16 * 1024;

/// An engine that is running.
pub struct Running {
  pub child: Child,
  pub port: u16,
  pub api_key: String,
  pub model_id: String,
  /// Counts engine starts, so a timer that belongs to an earlier engine knows it is out of date.
  pub generation: u64,
}

pub struct LaunchPlan<'a> {
  pub binary: &'a Path,
  pub model_path: &'a Path,
  pub mmproj_path: Option<&'a Path>,
  pub context_size: u32,
  pub threads: u32,
  /// Extra options that come with the engine release (they were tested together with it).
  pub extra_args: &'a [String],
  /// Where the engine writes what it says, so a failure can be explained.
  pub log: &'a Path,
}

pub fn free_port() -> Result<u16, String> {
  let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|_| "Folio could not find a free place on this computer to start Folio AI.".to_string())?;
  listener.local_addr().map(|address| address.port()).map_err(|_| "Folio could not find a free place on this computer to start Folio AI.".to_string())
}

pub fn random_key() -> Result<String, String> {
  let mut bytes = [0u8; 24];
  getrandom::fill(&mut bytes).map_err(|_| "This computer could not make a safe password for Folio AI.".to_string())?;
  Ok(hex::encode(bytes))
}

pub fn build_args(plan: &LaunchPlan, port: u16, key: &str) -> Vec<String> {
  let mut args = vec![
    "-m".to_string(),
    plan.model_path.to_string_lossy().into_owned(),
    "--host".into(),
    "127.0.0.1".into(),
    "--port".into(),
    port.to_string(),
    "--api-key".into(),
    key.to_string(),
    "-c".into(),
    plan.context_size.to_string(),
    "-np".into(),
    "1".into(),
    "-t".into(),
    plan.threads.to_string(),
  ];
  if let Some(mmproj) = plan.mmproj_path {
    args.push("--mmproj".into());
    args.push(mmproj.to_string_lossy().into_owned());
  }
  args.extend(plan.extra_args.iter().cloned());
  args
}

#[derive(Debug, PartialEq, Eq)]
pub enum Failure {
  /// Another program was already using the port: try again with a new one.
  PortTaken,
  Message(String),
}

/// Turns what the engine said (and how it ended) into a sentence a person can act on.
pub fn classify_failure(log_tail: &str, exit_code: Option<i32>) -> Failure {
  let log = log_tail.to_ascii_lowercase();
  if log.contains("address already in use") || log.contains("couldn't bind") || log.contains("failed to bind") {
    return Failure::PortTaken;
  }
  let message = if log.contains("unknown model architecture") || log.contains("unknown pre-tokenizer") {
    "The on-device engine in this version of Folio does not know this model yet. Update Folio and try again."
  } else if log.contains("out of memory") || log.contains("failed to allocate") || log.contains("unable to allocate") || log.contains("bad_alloc") || log.contains("cannot allocate memory") {
    "This computer ran out of memory while starting Folio AI. Close other programs (browsers use a lot) and try again, or use Folio AI Lite."
  } else if log.contains("failed to load model") || log.contains("invalid magic") || log.contains("unexpected end of file") {
    "Folio AI's model file could not be read. Remove Folio AI in settings and download it again."
  } else if matches!(exit_code, Some(225)) {
    "Security software on this computer (such as McAfee) stopped the on-device engine as a threat. Allow Folio's folder in it, then try again."
  } else if matches!(exit_code, Some(-1073741515)) {
    "Windows says a part it needs is missing. Install the \"Microsoft Visual C++ Redistributable\" from Microsoft, then try again."
  } else {
    "Folio AI stopped while starting. Try again; if it keeps happening, remove Folio AI in settings and download it again."
  };
  Failure::Message(message.to_string())
}

pub fn log_tail(log: &Path) -> String {
  let Ok(mut file) = File::open(log) else { return String::new() };
  let length = file.metadata().map(|meta| meta.len()).unwrap_or(0);
  if length > LOG_TAIL_BYTES && file.seek(SeekFrom::Start(length - LOG_TAIL_BYTES)).is_err() {
    return String::new();
  }
  let mut bytes = Vec::new();
  let _ = file.read_to_end(&mut bytes);
  String::from_utf8_lossy(&bytes).into_owned()
}

fn spawn(plan: &LaunchPlan, port: u16, key: &str) -> Result<Child, String> {
  let log_file = File::create(plan.log).map_err(|_| "Folio could not write the engine's notes. Check that the disk has free space.".to_string())?;
  let log_again = log_file.try_clone().map_err(|_| "Folio could not write the engine's notes. Check that the disk has free space.".to_string())?;
  let mut command = Command::new(plan.binary);
  command.args(build_args(plan, port, key)).stdin(Stdio::null()).stdout(Stdio::from(log_file)).stderr(Stdio::from(log_again));
  if let Some(folder) = plan.binary.parent() {
    command.current_dir(folder);
    // The engine's own libraries sit next to it.
    #[cfg(target_os = "linux")]
    {
      let mut value = folder.as_os_str().to_os_string();
      if let Some(existing) = std::env::var_os("LD_LIBRARY_PATH") {
        value.push(":");
        value.push(existing);
      }
      command.env("LD_LIBRARY_PATH", value);
    }
    #[cfg(target_os = "macos")]
    {
      let mut value = folder.as_os_str().to_os_string();
      if let Some(existing) = std::env::var_os("DYLD_LIBRARY_PATH") {
        value.push(":");
        value.push(existing);
      }
      command.env("DYLD_LIBRARY_PATH", value);
    }
  }
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    // No console window, and lower priority than Folio itself so the rest of the computer stays usable.
    command.creation_flags(0x0800_0000 | 0x0000_4000);
  }
  command.spawn().map_err(|error| match error.kind() {
    std::io::ErrorKind::PermissionDenied => "Security software on this computer (such as McAfee) did not allow the on-device engine to start. Allow Folio's folder in it, then try again.".to_string(),
    std::io::ErrorKind::NotFound => "Folio AI's engine file is missing. Remove Folio AI in settings and download it again.".to_string(),
    _ => format!("Folio could not start the on-device engine ({error})."),
  })
}

fn healthy(client: &reqwest::blocking::Client, port: u16, key: &str) -> bool {
  client
    .get(format!("http://127.0.0.1:{port}/health"))
    .bearer_auth(key)
    .send()
    .map(|response| response.status().is_success())
    .unwrap_or(false)
}

/// Starts the engine and waits until its model has loaded. Returns the program, its port and its password.
pub fn launch(plan: &LaunchPlan, limit: Duration, cancel: &AtomicBool) -> Result<(Child, u16, String), String> {
  let client = reqwest::blocking::Client::builder()
    // Requests to this computer never go through a proxy.
    .no_proxy()
    .timeout(Duration::from_secs(3))
    .build()
    .map_err(|_| "Folio could not check on the on-device engine.".to_string())?;
  'attempt: for attempt in 1..=ATTEMPTS {
    let port = free_port()?;
    let key = random_key()?;
    let mut child = spawn(plan, port, &key)?;
    let started = Instant::now();
    loop {
      if cancel.load(Ordering::Relaxed) {
        stop_child(&mut child);
        return Err("Starting Folio AI was cancelled.".into());
      }
      match child.try_wait() {
        Ok(Some(status)) => {
          return match classify_failure(&log_tail(plan.log), status.code()) {
            Failure::PortTaken if attempt < ATTEMPTS => continue 'attempt,
            Failure::PortTaken => Err("Folio could not find a free place on this computer to start Folio AI. Restart the computer and try again.".into()),
            Failure::Message(text) => Err(text),
          };
        }
        Ok(None) => {}
        Err(_) => {
          stop_child(&mut child);
          return Err("Folio lost track of the on-device engine. Try again.".into());
        }
      }
      if healthy(&client, port, &key) {
        return Ok((child, port, key));
      }
      if started.elapsed() > limit {
        stop_child(&mut child);
        return Err("Folio AI took too long to start. This computer may be too slow or too busy for it. Close other programs and try again, or use Folio AI Lite.".into());
      }
      std::thread::sleep(Duration::from_millis(250));
    }
  }
  Err("Folio AI could not start. Try again.".into())
}

pub fn stop_child(child: &mut Child) {
  let _ = child.kill();
  let _ = child.wait();
}

/// Whether the engine is still running.
pub fn alive(child: &mut Child) -> bool {
  matches!(child.try_wait(), Ok(None))
}

/// Ends engine programs left over from an earlier run of Folio that did not close them (a crash, for example), so
/// they do not keep using memory. Only programs that live inside Folio's own engine folder are touched.
pub fn kill_stale(engine_folder: &Path) {
  use sysinfo::{ProcessesToUpdate, System};
  let Ok(base) = engine_folder.canonicalize() else { return };
  let mut system = System::new();
  system.refresh_processes(ProcessesToUpdate::All, true);
  for process in system.processes().values() {
    if let Some(exe) = process.exe()
      && exe.starts_with(&base)
    {
      process.kill();
    }
  }
}

pub fn engine_log_path(root: &Path) -> PathBuf {
  root.join("engine.log")
}

pub fn make_folder(path: &Path) -> Result<(), String> {
  fs::create_dir_all(path).map_err(|error| super::files::describe_io(&error, "create Folio AI's folder"))
}

#[cfg(all(test, unix))]
pub mod tests {
  use super::*;
  use std::os::unix::fs::PermissionsExt;

  /// A stand-in for llama-server written in Python: it answers /health (busy for a moment, as a loading model
  /// is) and one chat route, and insists on the password.
  pub const FAKE_SERVER: &str = r#"#!/usr/bin/env python3
import sys, json, time
from http.server import BaseHTTPRequestHandler, HTTPServer
args = sys.argv[1:]
def opt(name):
    return args[args.index(name) + 1] if name in args else None
open(__file__ + ".args", "w").write(" ".join(args))
port = int(opt("--port")); key = opt("--api-key")
born = time.time()
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        if self.path == "/health":
            if time.time() - born < 0.6: return self.reply(503, {"error": "loading"})
            return self.reply(200, {"status": "ok"})
        self.reply(404, {})
    def do_POST(self):
        if self.headers.get("Authorization") != "Bearer " + key: return self.reply(401, {"error": "no"})
        self.rfile.read(int(self.headers.get("Content-Length", "0")))
        self.reply(200, {"choices": [{"message": {"role": "assistant", "content": "hello from the fake engine"}}]})
HTTPServer(("127.0.0.1", port), H).serve_forever()
"#;

  pub fn write_program(folder: &Path, name: &str, script: &str) -> PathBuf {
    fs::create_dir_all(folder).unwrap();
    let path = folder.join(name);
    fs::write(&path, script).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    path
  }

  pub fn temp(name: &str) -> PathBuf {
    let folder = std::env::temp_dir().join(format!("folio-engine-test-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(&folder).unwrap();
    folder
  }

  fn plan<'a>(binary: &'a Path, model: &'a Path, log: &'a Path, extra: &'a [String], mmproj: Option<&'a Path>) -> LaunchPlan<'a> {
    LaunchPlan { binary, model_path: model, mmproj_path: mmproj, context_size: 4096, threads: 3, extra_args: extra, log }
  }

  #[test]
  fn the_engine_starts_answers_only_with_its_password_and_stops() {
    let folder = temp("run");
    let binary = write_program(&folder.join("bin"), "llama-server", FAKE_SERVER);
    let model = folder.join("model.gguf");
    fs::write(&model, b"x").unwrap();
    let log = folder.join("engine.log");
    let extra = vec!["--no-webui".to_string()];
    let mmproj = folder.join("mmproj.gguf");
    let (mut child, port, key) = launch(&plan(&binary, &model, &log, &extra, Some(&mmproj)), Duration::from_secs(20), &AtomicBool::new(false)).expect("the engine starts");
    assert!(alive(&mut child));
    let client = reqwest::blocking::Client::builder().no_proxy().build().unwrap();
    let url = format!("http://127.0.0.1:{port}/v1/chat/completions");
    assert_eq!(client.post(&url).body("{}").send().unwrap().status().as_u16(), 401, "no password, no answer");
    let answered = client.post(&url).bearer_auth(&key).body("{}").send().unwrap();
    assert_eq!(answered.status().as_u16(), 200);
    assert!(answered.text().unwrap().contains("hello from the fake engine"));
    // the engine was started with the options Folio promises
    let args = fs::read_to_string(format!("{}.args", binary.display())).unwrap();
    assert!(args.contains("--host 127.0.0.1") && args.contains(&format!("--port {port}")) && args.contains("-c 4096") && args.contains("-np 1") && args.contains("-t 3"), "{args}");
    assert!(args.contains(&format!("--api-key {key}")) && args.contains("--mmproj") && args.ends_with("--no-webui"), "{args}");
    stop_child(&mut child);
    assert!(!alive(&mut child));
    assert!(client.get(format!("http://127.0.0.1:{port}/health")).send().is_err(), "nothing answers once it is stopped");
  }

  #[test]
  fn an_engine_that_says_it_cannot_read_the_model_is_explained() {
    let folder = temp("arch");
    let binary = write_program(&folder, "llama-server", "#!/bin/sh\necho 'llama_model_load: error loading model: unknown model architecture: gemma9' >&2\nexit 1\n");
    let log = folder.join("engine.log");
    let model = folder.join("model.gguf");
    let result = launch(&plan(&binary, &model, &log, &[], None), Duration::from_secs(10), &AtomicBool::new(false));
    let Err(text) = result else { panic!("expected a failure") };
    assert!(text.contains("does not know this model yet"), "{text}");
  }

  #[test]
  fn an_engine_that_runs_out_of_memory_is_explained() {
    let folder = temp("oom");
    let binary = write_program(&folder, "llama-server", "#!/bin/sh\necho 'failed to allocate buffer' >&2\nexit 1\n");
    let Err(text) = launch(&plan(&binary, &folder.join("m"), &folder.join("log"), &[], None), Duration::from_secs(10), &AtomicBool::new(false)) else { panic!("expected a failure") };
    assert!(text.contains("ran out of memory") && text.contains("Folio AI Lite"), "{text}");
  }

  #[test]
  fn an_engine_that_never_answers_is_given_up_on() {
    let folder = temp("slow");
    let binary = write_program(&folder, "llama-server", "#!/bin/sh\nsleep 30\n");
    let started = Instant::now();
    let Err(text) = launch(&plan(&binary, &folder.join("m"), &folder.join("log"), &[], None), Duration::from_secs(2), &AtomicBool::new(false)) else { panic!("expected a failure") };
    assert!(text.contains("took too long"), "{text}");
    assert!(started.elapsed() < Duration::from_secs(10));
  }

  #[test]
  fn starting_can_be_cancelled() {
    let folder = temp("cancel");
    let binary = write_program(&folder, "llama-server", "#!/bin/sh\nsleep 30\n");
    let Err(text) = launch(&plan(&binary, &folder.join("m"), &folder.join("log"), &[], None), Duration::from_secs(20), &AtomicBool::new(true)) else { panic!("expected a failure") };
    assert!(text.contains("cancelled"), "{text}");
  }

  #[test]
  fn a_missing_engine_file_is_explained() {
    let folder = temp("missing");
    let Err(text) = launch(&plan(&folder.join("nope"), &folder.join("m"), &folder.join("log"), &[], None), Duration::from_secs(2), &AtomicBool::new(false)) else { panic!("expected a failure") };
    assert!(text.contains("engine file is missing"), "{text}");
  }

  #[test]
  fn leftover_engines_inside_folios_folder_are_ended() {
    let folder = temp("stale");
    // The real engine is a compiled program, so a compiled program (a copy of "sleep") stands in for it here.
    let real_sleep = ["/bin/sleep", "/usr/bin/sleep"].into_iter().map(Path::new).find(|path| path.exists()).expect("sleep exists");
    let inside = folder.join("engine").join("b1");
    fs::create_dir_all(&inside).unwrap();
    let binary = inside.join("llama-server");
    fs::copy(real_sleep, &binary).unwrap();
    let mut leftover = Command::new(&binary).arg("60").stdin(Stdio::null()).spawn().unwrap();
    // an unrelated program must survive
    let mut other = Command::new("sleep").arg("60").spawn().unwrap();
    std::thread::sleep(Duration::from_millis(300));
    kill_stale(&folder.join("engine"));
    std::thread::sleep(Duration::from_millis(500));
    assert!(!alive(&mut leftover), "the leftover engine was ended");
    assert!(alive(&mut other), "other programs are left alone");
    stop_child(&mut other);
  }

  #[test]
  fn arguments_are_built_in_the_documented_order() {
    let folder = Path::new("/x");
    let extra = vec!["--no-webui".to_string()];
    let plan = LaunchPlan { binary: &folder.join("llama-server"), model_path: &folder.join("model.gguf"), mmproj_path: None, context_size: 8192, threads: 2, extra_args: &extra, log: &folder.join("log") };
    let args = build_args(&plan, 5555, "k");
    assert_eq!(args.join(" "), "-m /x/model.gguf --host 127.0.0.1 --port 5555 --api-key k -c 8192 -np 1 -t 2 --no-webui");
  }
}

#[cfg(test)]
mod classify_tests {
  use super::*;

  #[test]
  fn problems_are_told_in_plain_words() {
    assert_eq!(classify_failure("bind: Address already in use", Some(1)), Failure::PortTaken);
    assert_eq!(classify_failure("", Some(225)), Failure::Message("Security software on this computer (such as McAfee) stopped the on-device engine as a threat. Allow Folio's folder in it, then try again.".into()));
    assert!(matches!(classify_failure("", Some(-1073741515)), Failure::Message(text) if text.contains("Visual C++")));
    assert!(matches!(classify_failure("error: invalid magic characters", Some(1)), Failure::Message(text) if text.contains("download it again")));
    assert!(matches!(classify_failure("???", None), Failure::Message(text) if text.contains("stopped while starting")));
  }

  #[test]
  fn the_end_of_a_long_log_is_read() {
    let folder = std::env::temp_dir().join(format!("folio-log-test-{}", std::process::id()));
    let _ = fs::create_dir_all(&folder);
    let log = folder.join("engine.log");
    let mut text = "x".repeat(40_000);
    text.push_str("unknown model architecture");
    fs::write(&log, text).unwrap();
    let tail = log_tail(&log);
    assert!(tail.len() <= 16 * 1024 + 4 && tail.ends_with("unknown model architecture"));
    assert_eq!(log_tail(&folder.join("none.log")), "");
  }
}
