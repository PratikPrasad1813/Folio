//! The list of files Folio AI is made of: the on-device engine for each kind of computer and the model files.
//!
//! The list is part of the app and records the exact address, size and SHA-256 fingerprint of every file. Folio
//! only uses a file whose fingerprint matches, so a damaged or swapped download is never run. A list entry that
//! has no fingerprint yet is "not ready": the app says so instead of downloading something it cannot check.

use serde::Deserialize;

/// The list that comes with this build of Folio.
pub const BUNDLED: &str = include_str!("../../engine-manifest.json");

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
  pub version: u32,
  pub engine: Engine,
  pub models: Vec<Model>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Engine {
  /// The llama.cpp release the builds come from, for example "b6000".
  pub release: String,
  /// Extra start-up options this release was tested with.
  #[serde(default)]
  pub args: Vec<String>,
  pub builds: Vec<Build>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Build {
  /// "windows-x64", "macos-arm64", "macos-x64" or "linux-x64".
  pub platform: String,
  pub url: String,
  pub sha256: String,
  pub size: u64,
  /// "zip" or "tar.gz".
  pub archive: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
  /// "folio-ai" or "folio-ai-lite".
  pub id: String,
  pub context_size: u32,
  /// True when the model can read pictures (it then has a "mmproj" file).
  pub vision: bool,
  /// Computers with less memory than this are told so before anything is downloaded.
  pub min_ram_gb: f64,
  pub files: Vec<ModelFile>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelFile {
  pub name: String,
  /// "model" or "mmproj".
  pub role: String,
  pub url: String,
  pub sha256: String,
  pub size: u64,
}

/// Exactly 64 hexadecimal characters.
pub fn is_fingerprint(text: &str) -> bool {
  text.len() == 64 && text.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn is_web_address(text: &str) -> bool {
  // Only secure addresses are used. (The tests of this program use a small web server on this computer.)
  text.starts_with("https://") || (cfg!(test) && text.starts_with("http://127.0.0.1:"))
}

impl Manifest {
  pub fn parse(text: &str) -> Result<Manifest, String> {
    let manifest: Manifest = serde_json::from_str(text).map_err(|error| format!("The file list is damaged: {error}"))?;
    if manifest.version != 1 {
      return Err("The file list is from a different version of Folio.".into());
    }
    Ok(manifest)
  }

  pub fn bundled() -> Result<Manifest, String> {
    Manifest::parse(BUNDLED)
  }

  pub fn build_for(&self, platform: &str) -> Option<&Build> {
    self.engine.builds.iter().find(|build| build.platform == platform)
  }

  pub fn model(&self, id: &str) -> Option<&Model> {
    self.models.iter().find(|model| model.id == id)
  }
}

impl Build {
  pub fn ready(&self) -> bool {
    is_web_address(&self.url) && is_fingerprint(&self.sha256) && self.size > 0 && matches!(self.archive.as_str(), "zip" | "tar.gz")
  }
}

impl ModelFile {
  pub fn ready(&self) -> bool {
    is_web_address(&self.url) && is_fingerprint(&self.sha256) && self.size > 0 && safe_file_name(&self.name)
  }
}

impl Model {
  pub fn ready(&self) -> bool {
    self.files.iter().any(|file| file.role == "model") && self.files.iter().all(ModelFile::ready) && (!self.vision || self.files.iter().any(|file| file.role == "mmproj"))
  }

  pub fn total_bytes(&self) -> u64 {
    self.files.iter().map(|file| file.size).sum()
  }
}

/// A plain file name: no folders, no "..", nothing that could point outside Folio's own folder.
pub fn safe_file_name(name: &str) -> bool {
  !name.is_empty() && name.len() <= 80 && name != "." && name != ".." && name.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_'))
}

/// Which kind of computer this is, in the words the file list uses, or None when there is no on-device engine for it.
pub fn current_platform() -> Option<&'static str> {
  if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
    Some("windows-x64")
  } else if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
    Some("macos-arm64")
  } else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
    Some("macos-x64")
  } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
    Some("linux-x64")
  } else {
    None
  }
}

#[cfg(test)]
pub mod tests {
  use super::*;

  pub const FINGERPRINT: &str = "740185b21d22ceb83a11c3aa62ad5842ef32c70f6096d756bbee85a1e4ec34b8";

  pub fn sample() -> String {
    format!(
      r#"{{
        "version": 1,
        "engine": {{ "release": "b1", "args": ["--no-webui"], "builds": [
          {{ "platform": "linux-x64", "url": "https://example.com/engine.tar.gz", "sha256": "{FINGERPRINT}", "size": 10, "archive": "tar.gz" }}
        ] }},
        "models": [ {{ "id": "folio-ai-lite", "contextSize": 4096, "vision": false, "minRamGb": 3, "files": [
          {{ "name": "model.gguf", "role": "model", "url": "https://example.com/m.gguf", "sha256": "{FINGERPRINT}", "size": 5 }}
        ] }} ]
      }}"#
    )
  }

  #[test]
  fn the_bundled_list_is_readable_and_names_both_models() {
    let manifest = Manifest::bundled().expect("the bundled list parses");
    assert!(manifest.model("folio-ai").is_some());
    assert!(manifest.model("folio-ai-lite").is_some());
    assert!(manifest.model("folio-ai").unwrap().vision);
    assert!(!manifest.model("folio-ai-lite").unwrap().vision);
    for platform in ["windows-x64", "macos-arm64", "macos-x64", "linux-x64"] {
      assert!(manifest.build_for(platform).is_some(), "{platform} has an engine entry");
    }
    for model in &manifest.models {
      for file in &model.files {
        assert!(safe_file_name(&file.name), "{} is a plain file name", file.name);
      }
    }
  }

  #[test]
  fn an_entry_without_a_fingerprint_is_not_ready() {
    let mut manifest = Manifest::parse(&sample()).unwrap();
    manifest.models[0].files[0].sha256.clear();
    assert!(!manifest.models[0].ready());
    manifest.engine.builds[0].sha256.clear();
    assert!(!manifest.engine.builds[0].ready());
  }

  #[test]
  fn a_complete_entry_is_ready_and_a_changed_one_is_not() {
    let manifest = Manifest::parse(&sample()).unwrap();
    let model = manifest.model("folio-ai-lite").unwrap();
    assert!(model.ready());
    assert_eq!(model.total_bytes(), 5);
    assert!(manifest.build_for("linux-x64").unwrap().ready());
    let mut broken = model.clone();
    broken.files[0].sha256 = "abc".into();
    assert!(!broken.ready());
    broken.files[0].sha256 = FINGERPRINT.into();
    broken.files[0].url = "http://example.com/plain".into();
    assert!(!broken.ready(), "only https addresses are used");
    broken.files[0].url = "https://example.com/m.gguf".into();
    broken.files[0].name = "../escape.gguf".into();
    assert!(!broken.ready(), "a file name cannot point outside Folio's folder");
  }

  #[test]
  fn a_vision_model_needs_its_picture_file() {
    let mut manifest = Manifest::parse(&sample()).unwrap();
    manifest.models[0].vision = true;
    assert!(!manifest.models[0].ready());
  }

  #[test]
  fn fingerprints_are_checked() {
    assert!(is_fingerprint(FINGERPRINT));
    assert!(!is_fingerprint(&FINGERPRINT[1..]));
    assert!(!is_fingerprint(&FINGERPRINT.replace('7', "g")));
  }

  #[test]
  fn a_list_from_another_version_is_refused() {
    assert!(Manifest::parse(&sample().replace("\"version\": 1", "\"version\": 2")).is_err());
    assert!(Manifest::parse("not json").is_err());
  }
}
