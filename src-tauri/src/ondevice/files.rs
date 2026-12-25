//! Downloading, checking and unpacking the files Folio AI needs.
//!
//! A download can be stopped and carried on later: what has arrived stays in a ".part" file and the next try asks
//! the server only for the rest. A file is only put in its place once its SHA-256 fingerprint matches the one in the
//! file list, so a damaged or swapped file is never used.

use std::{
  fs::{self, File, OpenOptions},
  io::{self, Read, Write},
  path::{Path, PathBuf},
  sync::atomic::{AtomicBool, Ordering},
  time::{Duration, Instant},
};

use sha2::{Digest, Sha256};

/// Why a file could not be fetched. The text is written for the person, not for a programmer.
#[derive(Debug, PartialEq, Eq)]
pub enum FetchError {
  Cancelled,
  Message(String),
}

impl FetchError {
  fn message(text: impl Into<String>) -> FetchError {
    FetchError::Message(text.into())
  }
}

/// What a download tells the caller as it goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Event {
  /// This many bytes of the file are on disk now.
  Received(u64),
  /// Everything has arrived and the fingerprint is being checked.
  Checking,
}

const MAX_ATTEMPTS: u32 = 5;

pub fn part_path(dest: &Path) -> PathBuf {
  let mut name = dest.file_name().map(|name| name.to_os_string()).unwrap_or_default();
  name.push(".part");
  dest.with_file_name(name)
}

/// A file problem in plain words.
pub fn describe_io(error: &io::Error, doing: &str) -> String {
  match error.kind() {
    io::ErrorKind::StorageFull => "There is not enough free space on this computer. Free some space and try again; the download carries on where it stopped.".to_string(),
    io::ErrorKind::PermissionDenied => format!("Folio was not allowed to {doing}. Security software (such as McAfee) can do this: allow Folio in it, then try again."),
    _ => format!("Folio could not {doing} ({error})."),
  }
}

/// The SHA-256 fingerprint of a file as 64 lower-case hexadecimal characters.
pub fn sha256_file(path: &Path, cancel: &AtomicBool) -> Result<String, FetchError> {
  let mut file = File::open(path).map_err(|error| FetchError::message(describe_io(&error, "read a downloaded file")))?;
  let mut hasher = Sha256::new();
  let mut buffer = vec![0u8; 1024 * 1024];
  loop {
    if cancel.load(Ordering::Relaxed) {
      return Err(FetchError::Cancelled);
    }
    let count = file.read(&mut buffer).map_err(|error| FetchError::message(describe_io(&error, "read a downloaded file")))?;
    if count == 0 {
      break;
    }
    hasher.update(&buffer[..count]);
  }
  Ok(hex::encode(hasher.finalize()))
}

fn client() -> Result<reqwest::Client, FetchError> {
  reqwest::Client::builder()
    .connect_timeout(Duration::from_secs(20))
    .user_agent(concat!("Folio/", env!("CARGO_PKG_VERSION")))
    .build()
    .map_err(|_| FetchError::message("Folio could not start a download on this computer."))
}

const NETWORK_SLOW: &str = "The download stopped because the internet connection was too slow or dropped. Press Download to carry on where it stopped.";
/// A download that receives nothing for this long is treated as dropped.
const STALL_LIMIT: Duration = Duration::from_secs(60);

fn network_message(error: &reqwest::Error) -> String {
  if error.is_timeout() {
    NETWORK_SLOW.to_string()
  } else if error.is_connect() {
    "Folio could not reach the download site. Check your internet connection (or a firewall or VPN) and try again.".to_string()
  } else {
    "The download was interrupted. Press Download to carry on where it stopped.".to_string()
  }
}

/// Fetches the file into `part`, carrying on from what is already there. Returns when the file is complete or the
/// attempts run out.
async fn fetch_into(url: &str, part: &Path, size: u64, cancel: &AtomicBool, on_event: &mut dyn FnMut(Event)) -> Result<(), FetchError> {
  let http = client()?;
  let mut have = fs::metadata(part).map(|meta| meta.len()).unwrap_or(0);
  if have > size {
    let _ = fs::remove_file(part);
    have = 0;
  }
  let mut attempt = 0;
  let mut last_problem = String::new();
  while have < size {
    if cancel.load(Ordering::Relaxed) {
      return Err(FetchError::Cancelled);
    }
    attempt += 1;
    if attempt > MAX_ATTEMPTS {
      return Err(FetchError::message(if last_problem.is_empty() { "The download did not finish. Press Download to try again.".to_string() } else { last_problem }));
    }
    if attempt > 1 {
      tokio::time::sleep(Duration::from_millis(1500 * u64::from(attempt - 1))).await;
    }
    let mut request = http.get(url);
    if have > 0 {
      request = request.header(reqwest::header::RANGE, format!("bytes={have}-"));
    }
    let mut response = match request.send().await {
      Ok(response) => response,
      Err(error) => {
        last_problem = network_message(&error);
        continue;
      }
    };
    let status = response.status().as_u16();
    let mut options = OpenOptions::new();
    match status {
      206 => {
        options.append(true).create(true);
      }
      200 => {
        // The server sent the whole file (it ignored the request for the rest): start the file again.
        have = 0;
        options.write(true).create(true).truncate(true);
      }
      416 => {
        // The part on disk does not fit the file on the server any more.
        let _ = fs::remove_file(part);
        have = 0;
        continue;
      }
      404 | 410 => return Err(FetchError::message("The download site no longer has this file. Folio needs an update to get it.")),
      401 | 403 => return Err(FetchError::message("The download site refused the request. A firewall, VPN or school or work network may be blocking it.")),
      other => {
        last_problem = format!("The download site answered with an error ({other}). Try again in a few minutes.");
        continue;
      }
    }
    let mut out = options.open(part).map_err(|error| FetchError::message(describe_io(&error, "save the download")))?;
    let mut last_data = Instant::now();
    loop {
      if cancel.load(Ordering::Relaxed) {
        let _ = out.flush();
        return Err(FetchError::Cancelled);
      }
      // Wait in short turns so that Stop is noticed quickly even when nothing is arriving.
      match tokio::time::timeout(Duration::from_millis(500), response.chunk()).await {
        Ok(Ok(Some(bytes))) => {
          out.write_all(&bytes).map_err(|error| FetchError::message(describe_io(&error, "save the download")))?;
          have += bytes.len() as u64;
          last_data = Instant::now();
          on_event(Event::Received(have.min(size)));
          if have > size {
            break;
          }
        }
        Ok(Ok(None)) => break,
        Ok(Err(error)) => {
          last_problem = network_message(&error);
          break;
        }
        Err(_) => {
          if last_data.elapsed() > STALL_LIMIT {
            last_problem = NETWORK_SLOW.to_string();
            break;
          }
        }
      }
    }
    let _ = out.flush();
    drop(out);
    have = fs::metadata(part).map(|meta| meta.len()).unwrap_or(0);
    if have > size {
      break;
    }
  }
  Ok(())
}

/// Downloads `url` to `dest` and checks it against `sha256` (and `size`, the length the file list promises).
/// Returns Ok when `dest` holds exactly the file that was asked for. Must be called from a plain thread, not from
/// inside an async task.
pub fn download(url: &str, dest: &Path, sha256: &str, size: u64, cancel: &AtomicBool, on_event: &mut dyn FnMut(Event)) -> Result<(), FetchError> {
  if let Some(folder) = dest.parent() {
    fs::create_dir_all(folder).map_err(|error| FetchError::message(describe_io(&error, "create a folder for the download")))?;
  }
  // A file that is already in place and correct is not downloaded again.
  if dest.exists() {
    if fs::metadata(dest).map(|meta| meta.len()).unwrap_or(0) == size && sha256_file(dest, cancel)? == sha256 {
      on_event(Event::Received(size));
      return Ok(());
    }
    let _ = fs::remove_file(dest);
  }
  let part = part_path(dest);
  tauri::async_runtime::block_on(fetch_into(url, &part, size, cancel, on_event))?;
  let have = fs::metadata(&part).map(|meta| meta.len()).unwrap_or(0);
  if have != size {
    // More or less than the list promised: this is not the file Folio expects.
    let _ = fs::remove_file(&part);
    return Err(FetchError::message("The downloaded file was not the size Folio expected, so it was thrown away. Try again; if it keeps happening, a network filter may be changing the download."));
  }
  on_event(Event::Checking);
  let found = sha256_file(&part, cancel)?;
  if found != sha256 {
    let _ = fs::remove_file(&part);
    return Err(FetchError::message("The downloaded file did not pass Folio's safety check, so it was thrown away and nothing was installed. Try again; if it keeps happening, a network filter may be changing the download."));
  }
  fs::rename(&part, dest).map_err(|error| FetchError::message(describe_io(&error, "finish the download")))?;
  Ok(())
}

/// Unpacks a downloaded engine archive ("zip" or "tar.gz") into `dest`.
pub fn extract(archive: &Path, kind: &str, dest: &Path) -> Result<(), String> {
  let unpack_error = |error: &dyn std::fmt::Display| format!("Folio could not unpack the on-device engine ({error}). Security software may be blocking it, or the disk may be full.");
  fs::create_dir_all(dest).map_err(|error| describe_io(&error, "create the engine folder"))?;
  match kind {
    "zip" => {
      let file = File::open(archive).map_err(|error| describe_io(&error, "open the engine download"))?;
      let mut zip = zip::ZipArchive::new(file).map_err(|error| unpack_error(&error))?;
      for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(|error| unpack_error(&error))?;
        // A name that points outside the folder ("../") is skipped.
        let Some(relative) = entry.enclosed_name() else { continue };
        let target = dest.join(relative);
        if entry.is_dir() {
          fs::create_dir_all(&target).map_err(|error| unpack_error(&error))?;
          continue;
        }
        if let Some(parent) = target.parent() {
          fs::create_dir_all(parent).map_err(|error| unpack_error(&error))?;
        }
        let mut out = File::create(&target).map_err(|error| unpack_error(&error))?;
        io::copy(&mut entry, &mut out).map_err(|error| unpack_error(&error))?;
        #[cfg(unix)]
        if let Some(mode) = entry.unix_mode() {
          use std::os::unix::fs::PermissionsExt;
          let _ = fs::set_permissions(&target, fs::Permissions::from_mode(mode));
        }
      }
      Ok(())
    }
    "tar.gz" => {
      let file = File::open(archive).map_err(|error| describe_io(&error, "open the engine download"))?;
      let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(file));
      // `unpack` refuses entries that would land outside `dest`.
      tar.unpack(dest).map_err(|error| unpack_error(&error))
    }
    _ => Err("Folio does not know how to unpack this engine download.".into()),
  }
}

/// Finds a program by file name inside a folder (and the folders in it).
pub fn find_file(folder: &Path, name: &str) -> Option<PathBuf> {
  let entries = fs::read_dir(folder).ok()?;
  let mut folders = Vec::new();
  for entry in entries.flatten() {
    let path = entry.path();
    if path.is_dir() {
      folders.push(path);
    } else if path.file_name().is_some_and(|found| found == name) {
      return Some(path);
    }
  }
  folders.iter().find_map(|inside| find_file(inside, name))
}

/// Makes a file runnable (needed on macOS and Linux after unpacking).
pub fn make_runnable(path: &Path) {
  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = fs::metadata(path) {
      let mut permissions = meta.permissions();
      permissions.set_mode(permissions.mode() | 0o755);
      let _ = fs::set_permissions(path, permissions);
    }
  }
  #[cfg(not(unix))]
  let _ = path;
}

#[cfg(test)]
pub mod tests {
  use super::*;
  use std::{
    io::{BufRead, BufReader},
    net::{TcpListener, TcpStream},
    sync::{Arc, Mutex},
    thread,
  };

  /// A small web server for the tests. It can hand out a file in pieces (honouring "Range") and can drop the
  /// connection part-way through, to act like a bad network.
  pub struct TestServer {
    pub address: String,
    pub requests: Arc<Mutex<Vec<String>>>,
  }

  /// How the server treats the first request: `Some(n)` cuts the connection after n bytes of the body.
  pub fn serve(body: Vec<u8>, cut_first_after: Option<usize>, ignore_range: bool) -> TestServer {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    let requests = Arc::new(Mutex::new(Vec::new()));
    let log = requests.clone();
    thread::spawn(move || {
      for (served, stream) in listener.incoming().enumerate() {
        let Ok(stream) = stream else { break };
        let body = body.clone();
        let log = log.clone();
        let first = served == 0;
        thread::spawn(move || handle(stream, &body, if first { cut_first_after } else { None }, ignore_range, &log));
      }
    });
    TestServer { address, requests }
  }

  fn handle(mut stream: TcpStream, body: &[u8], cut_after: Option<usize>, ignore_range: bool, log: &Mutex<Vec<String>>) {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut line = String::new();
    let mut range_start = 0usize;
    let mut asked_range = false;
    if reader.read_line(&mut line).is_err() {
      return;
    }
    let path = line.split_whitespace().nth(1).unwrap_or("/").to_string();
    loop {
      let mut header = String::new();
      if reader.read_line(&mut header).unwrap_or(0) == 0 || header == "\r\n" {
        break;
      }
      if let Some(value) = header.to_ascii_lowercase().strip_prefix("range: bytes=") {
        range_start = value.trim().trim_end_matches('-').parse().unwrap_or(0);
        asked_range = true;
      }
    }
    log.lock().unwrap().push(format!("{path} range={}", if asked_range { range_start.to_string() } else { "none".into() }));
    if path == "/missing" {
      let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      return;
    }
    if path == "/refused" {
      let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      return;
    }
    let (status, start) = if asked_range && !ignore_range { ("206 Partial Content", range_start.min(body.len())) } else { ("200 OK", 0) };
    let slice = &body[start..];
    let mut head = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n", slice.len());
    if status.starts_with("206") {
      head.push_str(&format!("Content-Range: bytes {start}-{}/{}\r\n", body.len() - 1, body.len()));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let send = cut_after.map(|cut| cut.min(slice.len())).unwrap_or(slice.len());
    let _ = stream.write_all(&slice[..send]);
    let _ = stream.flush();
  }

  pub fn bytes(count: usize) -> Vec<u8> {
    (0..count).map(|index| (index * 31 % 251) as u8).collect()
  }

  pub fn fingerprint(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
  }

  fn temp(name: &str) -> PathBuf {
    let folder = std::env::temp_dir().join(format!("folio-files-test-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(&folder).unwrap();
    folder
  }

  #[test]
  fn a_download_arrives_whole_and_is_checked() {
    let body = bytes(700_000);
    let server = serve(body.clone(), None, false);
    let folder = temp("whole");
    let dest = folder.join("model.gguf");
    let mut seen = Vec::new();
    let result = download(&format!("{}/file", server.address), &dest, &fingerprint(&body), body.len() as u64, &AtomicBool::new(false), &mut |event| seen.push(event));
    assert_eq!(result, Ok(()));
    assert_eq!(fs::read(&dest).unwrap(), body);
    assert!(!part_path(&dest).exists());
    assert!(seen.contains(&Event::Checking));
    assert_eq!(seen.iter().filter_map(|event| if let Event::Received(count) = event { Some(*count) } else { None }).max(), Some(700_000));
  }

  #[test]
  fn a_dropped_connection_carries_on_where_it_stopped() {
    let body = bytes(600_000);
    let server = serve(body.clone(), Some(250_000), false);
    let folder = temp("resume");
    let dest = folder.join("model.gguf");
    let result = download(&format!("{}/file", server.address), &dest, &fingerprint(&body), body.len() as u64, &AtomicBool::new(false), &mut |_| {});
    assert_eq!(result, Ok(()));
    assert_eq!(fs::read(&dest).unwrap(), body);
    let log = server.requests.lock().unwrap().clone();
    assert_eq!(log.len(), 2, "{log:?}");
    assert!(log[0].ends_with("range=none") && log[1].ends_with("range=250000"), "the second request asked only for the rest: {log:?}");
  }

  #[test]
  fn a_part_left_by_an_earlier_try_is_continued() {
    let body = bytes(400_000);
    let server = serve(body.clone(), None, false);
    let folder = temp("part");
    let dest = folder.join("model.gguf");
    fs::write(part_path(&dest), &body[..100_000]).unwrap();
    assert_eq!(download(&format!("{}/file", server.address), &dest, &fingerprint(&body), body.len() as u64, &AtomicBool::new(false), &mut |_| {}), Ok(()));
    assert_eq!(fs::read(&dest).unwrap(), body);
    assert!(server.requests.lock().unwrap()[0].ends_with("range=100000"));
  }

  #[test]
  fn a_server_that_ignores_the_request_for_the_rest_still_works() {
    let body = bytes(300_000);
    let server = serve(body.clone(), None, true);
    let folder = temp("ignore");
    let dest = folder.join("model.gguf");
    fs::write(part_path(&dest), &body[..50_000]).unwrap();
    assert_eq!(download(&format!("{}/file", server.address), &dest, &fingerprint(&body), body.len() as u64, &AtomicBool::new(false), &mut |_| {}), Ok(()));
    assert_eq!(fs::read(&dest).unwrap(), body);
  }

  #[test]
  fn a_file_with_the_wrong_fingerprint_is_thrown_away() {
    let body = bytes(200_000);
    let server = serve(body.clone(), None, false);
    let folder = temp("wrong");
    let dest = folder.join("model.gguf");
    let wrong = fingerprint(b"something else");
    let result = download(&format!("{}/file", server.address), &dest, &wrong, body.len() as u64, &AtomicBool::new(false), &mut |_| {});
    let Err(FetchError::Message(text)) = result else { panic!("expected a message") };
    assert!(text.contains("safety check") && text.contains("nothing was installed"), "{text}");
    assert!(!dest.exists() && !part_path(&dest).exists());
  }

  #[test]
  fn a_file_of_the_wrong_size_is_refused() {
    let body = bytes(200_000);
    let server = serve(body.clone(), None, false);
    let folder = temp("size");
    let dest = folder.join("model.gguf");
    let result = download(&format!("{}/file", server.address), &dest, &fingerprint(&body), 150_000, &AtomicBool::new(false), &mut |_| {});
    assert!(matches!(result, Err(FetchError::Message(text)) if text.contains("not the size")));
    assert!(!dest.exists() && !part_path(&dest).exists());
  }

  #[test]
  fn a_missing_or_blocked_file_is_explained() {
    let server = serve(bytes(10), None, false);
    let folder = temp("missing");
    let gone = download(&format!("{}/missing", server.address), &folder.join("a"), &fingerprint(b"x"), 10, &AtomicBool::new(false), &mut |_| {});
    assert!(matches!(gone, Err(FetchError::Message(text)) if text.contains("no longer has this file")));
    let blocked = download(&format!("{}/refused", server.address), &folder.join("b"), &fingerprint(b"x"), 10, &AtomicBool::new(false), &mut |_| {});
    assert!(matches!(blocked, Err(FetchError::Message(text)) if text.contains("firewall")));
  }

  #[test]
  fn stopping_keeps_what_has_arrived() {
    let body = bytes(900_000);
    let server = serve(body.clone(), None, false);
    let folder = temp("cancel");
    let dest = folder.join("model.gguf");
    let cancel = AtomicBool::new(false);
    let result = download(&format!("{}/file", server.address), &dest, &fingerprint(&body), body.len() as u64, &cancel, &mut |event| {
      if let Event::Received(count) = event && count > 300_000 {
        cancel.store(true, Ordering::Relaxed);
      }
    });
    assert_eq!(result, Err(FetchError::Cancelled));
    assert!(part_path(&dest).exists() && !dest.exists());
    // and the next try carries on from there
    cancel.store(false, Ordering::Relaxed);
    assert_eq!(download(&format!("{}/file", server.address), &dest, &fingerprint(&body), body.len() as u64, &cancel, &mut |_| {}), Ok(()));
    assert_eq!(fs::read(&dest).unwrap(), body);
  }

  #[test]
  fn a_file_already_in_place_is_not_downloaded_again() {
    let body = bytes(50_000);
    let server = serve(body.clone(), None, false);
    let folder = temp("inplace");
    let dest = folder.join("model.gguf");
    fs::write(&dest, &body).unwrap();
    assert_eq!(download(&format!("{}/file", server.address), &dest, &fingerprint(&body), body.len() as u64, &AtomicBool::new(false), &mut |_| {}), Ok(()));
    assert!(server.requests.lock().unwrap().is_empty());
  }

  #[test]
  fn tar_archives_unpack_and_the_program_is_found_and_made_runnable() {
    let folder = temp("tar");
    let archive = folder.join("engine.tar.gz");
    {
      let gz = flate2::write::GzEncoder::new(File::create(&archive).unwrap(), flate2::Compression::fast());
      let mut builder = tar::Builder::new(gz);
      let mut header = tar::Header::new_gnu();
      let content = b"#!/bin/sh\necho hi\n";
      header.set_size(content.len() as u64);
      header.set_mode(0o644);
      header.set_cksum();
      builder.append_data(&mut header, "llama-b1/bin/llama-server", &content[..]).unwrap();
      builder.into_inner().unwrap().finish().unwrap();
    }
    let out = folder.join("engine");
    extract(&archive, "tar.gz", &out).unwrap();
    let found = find_file(&out, "llama-server").expect("the program is found");
    make_runnable(&found);
    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt;
      assert!(fs::metadata(&found).unwrap().permissions().mode() & 0o100 != 0);
    }
    assert!(find_file(&out, "nothing-here").is_none());
  }

  #[test]
  fn zip_archives_unpack_and_names_that_escape_are_skipped() {
    let folder = temp("zip");
    let archive = folder.join("engine.zip");
    {
      let mut writer = zip::ZipWriter::new(File::create(&archive).unwrap());
      let options = zip::write::SimpleFileOptions::default();
      writer.start_file("llama-server.exe", options).unwrap();
      writer.write_all(b"MZ").unwrap();
      writer.start_file("../escape.txt", options).unwrap();
      writer.write_all(b"nope").unwrap();
      writer.finish().unwrap();
    }
    let out = folder.join("engine");
    extract(&archive, "zip", &out).unwrap();
    assert!(find_file(&out, "llama-server.exe").is_some());
    assert!(!folder.join("escape.txt").exists(), "nothing is written outside the engine folder");
    assert!(extract(&archive, "rar", &out).is_err());
  }

  #[test]
  fn problems_with_files_are_described_plainly() {
    let full = describe_io(&io::Error::from(io::ErrorKind::StorageFull), "save the download");
    assert!(full.contains("not enough free space"));
    let denied = describe_io(&io::Error::from(io::ErrorKind::PermissionDenied), "save the download");
    assert!(denied.contains("McAfee"));
  }
}
