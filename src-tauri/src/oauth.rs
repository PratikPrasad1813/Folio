//! The answer of "Connect Google Calendar" for someone who keeps Folio on this computer only.
//!
//! Google's way for desktop apps: the person signs in in their own web browser, and Google then sends that browser
//! to an address on this computer (`http://127.0.0.1:<port>`). Folio listens there just long enough to receive the
//! one-time code, answers with a short "you can close this page" note, and stops listening. Nothing elsewhere on the
//! network can reach the port, and only an answer carrying the random "state" Folio made up is accepted.

use std::{
  io::{Read, Write},
  net::{TcpListener, TcpStream},
  sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
    mpsc,
  },
  time::{Duration, Instant},
};

/// How long the person has to finish in their browser.
const WAIT: Duration = Duration::from_secs(10 * 60);
/// More than a browser ever sends here.
const MAX_REQUEST_BYTES: usize = 16 * 1024;

#[derive(serde::Serialize, Debug, PartialEq, Eq)]
pub struct Answer {
  code: Option<String>,
  error: Option<String>,
}

struct Waiting {
  state: String,
  cancel: Arc<AtomicBool>,
  receiver: Option<mpsc::Receiver<Answer>>,
}

/// The one connection that may be waiting for an answer.
#[derive(Default)]
pub struct OAuthState(Mutex<Option<Waiting>>);

/// Undoes the `%xx` writing of a value in an address.
fn decode(value: &str) -> String {
  let bytes = value.as_bytes();
  let mut out = Vec::with_capacity(bytes.len());
  let mut index = 0;
  while index < bytes.len() {
    match bytes[index] {
      b'%' => {
        if let Some(hex) = value.get(index + 1..index + 3)
          && let Ok(byte) = u8::from_str_radix(hex, 16)
        {
          out.push(byte);
          index += 3;
          continue;
        }
        out.push(b'%');
      }
      b'+' => out.push(b' '),
      byte => out.push(byte),
    }
    index += 1;
  }
  String::from_utf8_lossy(&out).into_owned()
}

/// The answer in the first line of a browser's request, if it is the one being waited for.
fn read_answer(request_line: &str, expected_state: &str) -> Option<Answer> {
  let mut parts = request_line.split_whitespace();
  if parts.next()? != "GET" {
    return None;
  }
  let (_, query) = parts.next()?.split_once('?')?;
  let (mut code, mut error, mut state) = (None, None, None);
  for pair in query.split('&') {
    let (name, value) = pair.split_once('=').unwrap_or((pair, ""));
    match name {
      "code" => code = Some(decode(value)),
      "error" => error = Some(decode(value)),
      "state" => state = Some(decode(value)),
      _ => {}
    }
  }
  if state.as_deref() != Some(expected_state) || (code.is_none() && error.is_none()) {
    return None;
  }
  Some(Answer { code, error })
}

fn respond(stream: &mut TcpStream, status: &str, heading: &str, text: &str) {
  let body = format!(
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Folio</title><style>body{{font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;line-height:1.5}}</style></head><body><h1>{heading}</h1><p>{text}</p></body></html>"
  );
  let reply = format!(
    "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
    body.len()
  );
  // The browser may already have gone; the code has been read either way.
  let _ = stream.write_all(reply.as_bytes());
  let _ = stream.flush();
}

/// Reads one request, replies to it, and says what it answered with.
fn handle(mut stream: TcpStream, expected_state: &str) -> Option<Answer> {
  let _ = stream.set_nonblocking(false);
  let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
  let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
  let mut request = Vec::new();
  let mut chunk = [0_u8; 1024];
  // All of the request is read before replying, so the browser never sees a broken connection.
  while !request.windows(4).any(|end| end == b"\r\n\r\n") && request.len() < MAX_REQUEST_BYTES {
    match stream.read(&mut chunk) {
      Ok(0) | Err(_) => break,
      Ok(read) => request.extend_from_slice(&chunk[..read]),
    }
  }
  let text = String::from_utf8_lossy(&request);
  let answer = read_answer(text.lines().next().unwrap_or(""), expected_state);
  match &answer {
    Some(Answer { code: Some(_), .. }) => respond(
      &mut stream,
      "200 OK",
      "You can close this page",
      "Go back to Folio to finish connecting Google Calendar.",
    ),
    Some(_) => respond(
      &mut stream,
      "200 OK",
      "Google Calendar was not connected",
      "You can close this page and try again from Folio.",
    ),
    None => respond(
      &mut stream,
      "404 Not Found",
      "Nothing here",
      "This page is only used while Folio connects to Google Calendar.",
    ),
  }
  answer
}

/// Starts listening. The answer arrives on the returned channel; the channel closes without one when the wait is
/// cancelled or takes too long.
fn listen(
  expected_state: String,
  wait: Duration,
  cancel: Arc<AtomicBool>,
) -> std::io::Result<(u16, mpsc::Receiver<Answer>)> {
  let listener = TcpListener::bind(("127.0.0.1", 0))?;
  listener.set_nonblocking(true)?;
  let port = listener.local_addr()?.port();
  let (sender, receiver) = mpsc::channel();
  std::thread::Builder::new()
    .name("folio-google-answer".into())
    .spawn(move || {
      let deadline = Instant::now() + wait;
      while !cancel.load(Ordering::SeqCst) && Instant::now() < deadline {
        match listener.accept() {
          Ok((stream, _)) => {
            if let Some(answer) = handle(stream, &expected_state) {
              let _ = sender.send(answer);
              break;
            }
          }
          Err(_) => std::thread::sleep(Duration::from_millis(100)),
        }
      }
    })?;
  Ok((port, receiver))
}

/// Opens the port Google will answer to. Starting again replaces an earlier, unfinished connection.
#[tauri::command]
pub fn google_loopback_start(
  oauth: tauri::State<'_, OAuthState>,
  state: String,
) -> Result<u16, String> {
  let usable = (16..=128).contains(&state.len())
    && state
      .bytes()
      .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_');
  let failed = "Folio could not open a port on this computer to receive Google's answer. Check that your antivirus or firewall is not blocking Folio, then try again.";
  if !usable {
    return Err(failed.into());
  }
  let mut current = oauth.0.lock().map_err(|_| failed.to_string())?;
  if let Some(previous) = current.take() {
    previous.cancel.store(true, Ordering::SeqCst);
  }
  let cancel = Arc::new(AtomicBool::new(false));
  let (port, receiver) =
    listen(state.clone(), WAIT, cancel.clone()).map_err(|_| failed.to_string())?;
  *current = Some(Waiting {
    state,
    cancel,
    receiver: Some(receiver),
  });
  Ok(port)
}

/// Waits for Google's answer to the connection made with this `state`. "cancelled" means there will be none.
#[tauri::command]
pub async fn google_loopback_wait(
  oauth: tauri::State<'_, OAuthState>,
  state: String,
) -> Result<Answer, String> {
  let cancelled = || "cancelled".to_string();
  let receiver = oauth
    .0
    .lock()
    .map_err(|_| cancelled())?
    .as_mut()
    .filter(|waiting| waiting.state == state)
    .and_then(|waiting| waiting.receiver.take())
    .ok_or_else(cancelled)?;
  tauri::async_runtime::spawn_blocking(move || receiver.recv())
    .await
    .map_err(|_| cancelled())?
    .map_err(|_| cancelled())
}

#[cfg(test)]
mod tests {
  use super::*;

  const STATE: &str = "state-0123456789abcdef";

  fn send(port: u16, target: &str) -> String {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
    let request = format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
    stream.write_all(request.as_bytes()).expect("write");
    let mut reply = String::new();
    stream.read_to_string(&mut reply).expect("read");
    reply
  }

  #[test]
  fn only_the_expected_answer_is_accepted() {
    let answer = read_answer(
      &format!("GET /?state={STATE}&code=4%2F0Ab-c&scope=a+b HTTP/1.1"),
      STATE,
    );
    assert_eq!(
      answer,
      Some(Answer {
        code: Some("4/0Ab-c".into()),
        error: None
      })
    );
    let refused = read_answer(
      &format!("GET /?error=access_denied&state={STATE} HTTP/1.1"),
      STATE,
    );
    assert_eq!(
      refused.and_then(|answer| answer.error),
      Some("access_denied".into())
    );
    for wrong in [
      "GET /?state=someone-else&code=x HTTP/1.1",
      "GET /?code=x HTTP/1.1",
      "GET /favicon.ico HTTP/1.1",
      "POST /?code=x HTTP/1.1",
      "",
    ] {
      assert_eq!(read_answer(wrong, STATE), None, "{wrong}");
    }
  }

  #[test]
  fn broken_percent_writing_is_kept_as_it_is() {
    assert_eq!(decode("100%"), "100%");
    assert_eq!(decode("%zz%2F%é"), "%zz/%é");
  }

  #[test]
  fn a_browser_gets_a_page_and_the_code_arrives() {
    let cancel = Arc::new(AtomicBool::new(false));
    let (port, receiver) =
      listen(STATE.to_string(), Duration::from_secs(20), cancel).expect("listen");
    assert!(send(port, "/favicon.ico").starts_with("HTTP/1.1 404"));
    let page = send(port, &format!("/?state={STATE}&code=abc"));
    assert!(page.starts_with("HTTP/1.1 200"));
    assert!(page.contains("You can close this page"));
    let answer = receiver
      .recv_timeout(Duration::from_secs(10))
      .expect("answer");
    assert_eq!(answer.code.as_deref(), Some("abc"));
  }

  #[test]
  fn cancelling_ends_the_wait_without_an_answer() {
    let cancel = Arc::new(AtomicBool::new(false));
    let (_, receiver) =
      listen(STATE.to_string(), Duration::from_secs(60), cancel.clone()).expect("listen");
    cancel.store(true, Ordering::SeqCst);
    assert!(matches!(
      receiver.recv_timeout(Duration::from_secs(10)),
      Err(mpsc::RecvTimeoutError::Disconnected)
    ));
  }
}
