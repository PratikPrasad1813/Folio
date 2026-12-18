//! AI keys for a local user, kept on this computer.
//!
//! The key goes into the operating system's own password store (Windows
//! Credential Manager, the macOS Keychain, or the Secret Service on Linux).
//! Some computers have no password store Folio can use (a minimal Linux
//! desktop, or a policy that blocks it). There the key is kept in a small file
//! in Folio's data folder that only this user account can read, and the app
//! says so on screen.

use std::{
  collections::BTreeMap,
  fs,
  io::Write,
  path::{Path, PathBuf},
};

use tauri::{AppHandle, Manager};

const SERVICE: &str = "Folio AI";
const FALLBACK_FILE: &str = "ai-keys.json";
const MAX_SECRET_BYTES: usize = 1024;

#[derive(serde::Serialize)]
pub struct StoredSecret {
  value: String,
  /// "keychain" or "file".
  storage: &'static str,
}

/// Names are provider ids such as "openai": nothing else is accepted.
fn check_name(name: &str) -> Result<(), String> {
  let ok = !name.is_empty()
    && name.len() <= 32
    && name
      .bytes()
      .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-');
  if ok {
    Ok(())
  } else {
    Err("That provider name is not valid.".into())
  }
}

fn fallback_path(app: &AppHandle) -> Result<PathBuf, String> {
  app
    .path()
    .app_config_dir()
    .map(|folder| folder.join(FALLBACK_FILE))
    .map_err(|_| "Folio could not find its data folder on this computer.".into())
}

fn read_file(path: &Path) -> BTreeMap<String, String> {
  fs::read_to_string(path)
    .ok()
    .and_then(|text| serde_json::from_str(&text).ok())
    .unwrap_or_default()
}

fn write_file(path: &Path, entries: &BTreeMap<String, String>) -> std::io::Result<()> {
  let draft = path.with_extension("tmp");
  if entries.is_empty() {
    // Nothing is kept: the file goes, and so does any half-written copy a crash may have left.
    let _ = fs::remove_file(&draft);
    return match fs::remove_file(path) {
      Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
      _ => Ok(()),
    };
  }
  if let Some(folder) = path.parent() {
    fs::create_dir_all(folder)?;
  }
  // Written beside the old file and then swapped in, so a crash never leaves half a file. If anything goes
  // wrong the draft (which holds keys) is removed rather than left lying around.
  let written = write_draft(&draft, entries).and_then(|()| fs::rename(&draft, path));
  if written.is_err() {
    let _ = fs::remove_file(&draft);
  }
  written
}

fn write_draft(draft: &Path, entries: &BTreeMap<String, String>) -> std::io::Result<()> {
  let mut options = fs::OpenOptions::new();
  options.write(true).create(true).truncate(true);
  #[cfg(unix)]
  {
    use std::os::unix::fs::OpenOptionsExt;
    options.mode(0o600);
  }
  let mut file = options.open(draft)?;
  file.write_all(serde_json::to_string(entries)?.as_bytes())?;
  file.sync_all()
}

fn save(path: &Path, name: &str, value: &str) -> Result<&'static str, String> {
  let stored = keyring::Entry::new(SERVICE, name).and_then(|entry| entry.set_password(value));
  let mut entries = read_file(path);
  match stored {
    Ok(()) => {
      // No second copy is left behind once the password store has it.
      if entries.remove(name).is_some() {
        write_file(path, &entries)
          .map_err(|_| "Folio saved the key but could not remove its older copy.".to_string())?;
      }
      Ok("keychain")
    }
    Err(_) => {
      entries.insert(name.to_string(), value.to_string());
      write_file(path, &entries)
        .map_err(|_| "Folio could not save the key on this computer. Check that there is free disk space and that your antivirus is not blocking Folio.".to_string())?;
      Ok("file")
    }
  }
}

fn load(path: &Path, name: &str) -> Option<StoredSecret> {
  // The file is looked at first: it only holds a key when the password store
  // refused the latest save, so it is never older than what the store has.
  if let Some(value) = read_file(path).remove(name) {
    return Some(StoredSecret { value, storage: "file" });
  }
  keyring::Entry::new(SERVICE, name)
    .and_then(|entry| entry.get_password())
    .ok()
    .map(|value| StoredSecret { value, storage: "keychain" })
}

/// `in_store` is true when the app recorded that this key was put in the password store. Then a store that cannot
/// be reached is a failure (the key may still be in it). Otherwise there was nothing in it to remove.
fn remove(path: &Path, name: &str, in_store: bool) -> Result<(), String> {
  let failed = "Folio could not remove the saved key from this computer.";
  let mut entries = read_file(path);
  if entries.remove(name).is_some() {
    write_file(path, &entries).map_err(|_| failed.to_string())?;
  } else {
    // Also clears a draft that an interrupted save may have left beside the file.
    let _ = fs::remove_file(path.with_extension("tmp"));
  }
  match keyring::Entry::new(SERVICE, name).and_then(|entry| entry.delete_credential()) {
    Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
    // There is no password store here. That is only fine when no key was ever put in one.
    Err(keyring::Error::NoStorageAccess(_)) | Err(keyring::Error::PlatformFailure(_)) if !in_store => Ok(()),
    Err(_) => Err(failed.to_string()),
  }
}

/// Password stores can be slow (and may ask to be unlocked), so none of this runs on the window's thread.
async fn off_the_main_thread<T: Send + 'static>(
  work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
  tauri::async_runtime::spawn_blocking(work)
    .await
    .map_err(|_| "Folio could not reach the password store on this computer.".to_string())?
}

#[tauri::command]
pub async fn ai_secret_set(app: AppHandle, name: String, value: String) -> Result<String, String> {
  check_name(&name)?;
  if value.is_empty() || value.len() > MAX_SECRET_BYTES {
    return Err("That key is empty or too long to be an API key.".into());
  }
  let path = fallback_path(&app)?;
  off_the_main_thread(move || save(&path, &name, &value).map(str::to_string)).await
}

#[tauri::command]
pub async fn ai_secret_get(app: AppHandle, name: String) -> Result<Option<StoredSecret>, String> {
  check_name(&name)?;
  let path = fallback_path(&app)?;
  off_the_main_thread(move || Ok(load(&path, &name))).await
}

#[tauri::command]
pub async fn ai_secret_delete(app: AppHandle, name: String, in_store: Option<bool>) -> Result<(), String> {
  check_name(&name)?;
  let path = fallback_path(&app)?;
  off_the_main_thread(move || remove(&path, &name, in_store.unwrap_or(false))).await
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn only_provider_ids_are_accepted_as_names() {
    assert!(check_name("openai").is_ok());
    assert!(check_name("lm-studio2").is_ok());
    for bad in ["", "Open AI", "../x", "a/b", &"x".repeat(33)] {
      assert!(check_name(bad).is_err(), "{bad} should be refused");
    }
  }

  #[test]
  fn the_private_file_keeps_and_forgets_keys() {
    let folder = std::env::temp_dir().join(format!("folio-secrets-test-{}", std::process::id()));
    let path = folder.join(FALLBACK_FILE);
    let mut entries = BTreeMap::new();
    entries.insert("openai".to_string(), "example-value".to_string());
    write_file(&path, &entries).expect("write");
    assert_eq!(read_file(&path), entries);
    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt;
      let mode = fs::metadata(&path).expect("metadata").permissions().mode();
      assert_eq!(mode & 0o077, 0, "only this user may read the file");
    }
    write_file(&path, &BTreeMap::new()).expect("remove");
    assert!(!path.exists());
    let _ = fs::remove_dir_all(folder);
  }

  #[test]
  fn a_failed_save_leaves_no_draft_with_keys_in_it() {
    let folder = std::env::temp_dir().join(format!("folio-secrets-draft-{}", std::process::id()));
    let path = folder.join(FALLBACK_FILE);
    // A folder where the file should be makes the final swap fail.
    fs::create_dir_all(path.join("blocker")).expect("folder");
    let mut entries = BTreeMap::new();
    entries.insert("openai".to_string(), "example-value".to_string());
    assert!(write_file(&path, &entries).is_err());
    assert!(!path.with_extension("tmp").exists(), "the draft must not be left behind");
    let _ = fs::remove_dir_all(folder);
  }

  #[test]
  fn removing_a_key_also_clears_an_old_draft() {
    let folder = std::env::temp_dir().join(format!("folio-secrets-old-draft-{}", std::process::id()));
    let path = folder.join(FALLBACK_FILE);
    fs::create_dir_all(&folder).expect("folder");
    fs::write(path.with_extension("tmp"), "{}").expect("draft");
    // The password store may be missing in a test run, which is fine when no key was kept in it.
    let _ = remove(&path, "openai", false);
    assert!(!path.with_extension("tmp").exists());
    let _ = fs::remove_dir_all(folder);
  }
}
