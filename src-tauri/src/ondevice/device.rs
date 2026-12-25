//! What this computer can do: memory, processor and free disk space. Read only.

use std::path::Path;

use serde::Serialize;
use sysinfo::{Disks, System};

use super::manifest;

const GIB: f64 = 1024.0 * 1024.0 * 1024.0;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
  pub os: String,
  pub arch: String,
  /// The kind of computer in the words of the file list, or None when there is no on-device engine for it.
  pub platform: Option<String>,
  pub ram_gb: f64,
  pub cpu_cores: usize,
  pub free_disk_gb: Option<f64>,
}

pub fn read(folder: &Path) -> DeviceInfo {
  let mut system = System::new();
  system.refresh_memory();
  DeviceInfo {
    os: std::env::consts::OS.to_string(),
    arch: std::env::consts::ARCH.to_string(),
    platform: manifest::current_platform().map(str::to_string),
    ram_gb: (system.total_memory() as f64 / GIB * 10.0).round() / 10.0,
    cpu_cores: System::physical_core_count().unwrap_or_else(|| std::thread::available_parallelism().map(|count| count.get()).unwrap_or(2)),
    free_disk_gb: free_space(folder).map(|bytes| (bytes as f64 / GIB * 10.0).round() / 10.0),
  }
}

/// How many bytes are free on the disk that holds this folder (which may not exist yet).
pub fn free_space(folder: &Path) -> Option<u64> {
  let mut probe = folder;
  // The folder is made later; the disk it will be on is the disk of the nearest folder that exists.
  while !probe.exists() {
    probe = probe.parent()?;
  }
  let probe = probe.canonicalize().ok()?;
  let disks = Disks::new_with_refreshed_list();
  disks
    .list()
    .iter()
    .filter(|disk| probe.starts_with(disk.mount_point()))
    .max_by_key(|disk| disk.mount_point().as_os_str().len())
    .map(|disk| disk.available_space())
}

/// How many processor threads the model may use: most of the real cores, but always leaving some for Folio itself.
pub fn threads_for(cores: usize) -> u32 {
  cores.saturating_sub(1).clamp(1, 8) as u32
}

/// Whether this computer is big enough for a model, in plain words, or None when it is.
pub fn too_small_reason(device: &DeviceInfo, model_label: &str, min_ram_gb: f64) -> Option<String> {
  // Total memory is reported a little under the size on the box, so a small allowance is given.
  if device.ram_gb + 0.5 < min_ram_gb {
    return Some(format!(
      "This computer has {:.0} GB of memory and {model_label} needs about {min_ram_gb:.0} GB. It would run very slowly or not at all.",
      device.ram_gb
    ));
  }
  None
}

#[cfg(test)]
mod tests {
  use super::*;

  fn device(ram_gb: f64) -> DeviceInfo {
    DeviceInfo { os: "linux".into(), arch: "x86_64".into(), platform: Some("linux-x64".into()), ram_gb, cpu_cores: 4, free_disk_gb: Some(50.0) }
  }

  #[test]
  fn threads_leave_room_for_the_app() {
    assert_eq!(threads_for(1), 1);
    assert_eq!(threads_for(2), 1);
    assert_eq!(threads_for(4), 3);
    assert_eq!(threads_for(32), 8);
  }

  #[test]
  fn small_computers_are_told_before_anything_is_downloaded() {
    assert!(too_small_reason(&device(4.0), "Folio AI", 6.0).unwrap().contains("4 GB"));
    assert!(too_small_reason(&device(5.6), "Folio AI", 6.0).is_none(), "a 6 GB computer reports a little under 6");
    assert!(too_small_reason(&device(16.0), "Folio AI", 6.0).is_none());
  }

  #[test]
  fn this_computer_can_be_read() {
    let info = read(&std::env::temp_dir());
    assert!(info.ram_gb > 0.0);
    assert!(info.cpu_cores >= 1);
    assert!(info.free_disk_gb.is_some());
    // A folder that does not exist yet is measured on the disk it will be created on.
    assert!(free_space(&std::env::temp_dir().join("folio-not-yet-made").join("deeper")).is_some());
  }
}
