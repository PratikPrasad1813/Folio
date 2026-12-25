//! Reading the words out of a PDF on this computer, so a model that cannot open PDF files (Folio AI and Folio AI
//! Lite) can still read one. The file is read inside the app and goes nowhere else.

use std::{
  panic::{AssertUnwindSafe, catch_unwind},
  sync::mpsc,
  time::Duration,
};

use serde::Serialize;

/// The largest PDF that is opened. Only its words are used, so this is far more than a picture could be.
pub const MAX_PDF_BYTES: usize = 12 * 1024 * 1024;
/// More words than any request can carry; the rest of a long book is not worth the wait.
const MAX_CHARACTERS: usize = 150_000;
const TIME_LIMIT: Duration = Duration::from_secs(40);
/// A page with fewer letters than this counts as having no words (a scan, or only a picture).
const MIN_LETTERS: usize = 12;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PdfText {
  /// The words, page by page, each page starting with a "[Page 3]" line.
  pub text: String,
  pub pages: usize,
  /// True when the PDF was longer than what is kept.
  pub cut: bool,
}

/// Tidies what the reader found: no control characters, no trailing spaces, no long runs of empty lines.
fn tidy(page: &str) -> String {
  let mut out = String::with_capacity(page.len());
  let mut blank_run = 0;
  for line in page.replace('\r', "\n").lines() {
    let line: String = line.chars().filter(|c| *c == '\t' || !c.is_control()).collect();
    let line = line.trim_end();
    if line.trim().is_empty() {
      blank_run += 1;
      if blank_run > 1 {
        continue;
      }
    } else {
      blank_run = 0;
    }
    out.push_str(line);
    out.push('\n');
  }
  out.trim().to_string()
}

fn plain_error(raw: &str) -> String {
  let lower = raw.to_lowercase();
  if lower.contains("encrypt") || lower.contains("password") || lower.contains("decrypt") {
    return "This PDF is protected with a password, so Folio cannot read it. Save an unprotected copy and attach that.".into();
  }
  "Folio could not read this PDF. It may be damaged. Try saving or printing it to a new PDF and attach that.".into()
}

fn read_pages(bytes: &[u8]) -> Result<Vec<String>, String> {
  match catch_unwind(AssertUnwindSafe(|| pdf_extract::extract_text_from_mem_by_pages(bytes))) {
    Ok(Ok(pages)) => Ok(pages),
    Ok(Err(error)) => Err(plain_error(&error.to_string())),
    // The reader gave up on an odd file; that is a PDF problem, not a Folio problem.
    Err(_) => Err("Folio could not read this PDF. It may be damaged or made in an unusual way. Try saving or printing it to a new PDF and attach that.".into()),
  }
}

/// Builds the answer from what was read. Separate from `extract` so it can be tested without a PDF.
pub fn assemble(pages: Vec<String>) -> Result<PdfText, String> {
  let total = pages.len();
  let mut text = String::new();
  let mut cut = false;
  let mut letters = 0;
  for (index, page) in pages.iter().enumerate() {
    let page = tidy(page);
    if page.is_empty() {
      continue;
    }
    letters += page.chars().filter(|c| c.is_alphanumeric()).count();
    let block = format!("[Page {}]\n{}\n\n", index + 1, page);
    if text.chars().count() + block.chars().count() > MAX_CHARACTERS {
      let room = MAX_CHARACTERS.saturating_sub(text.chars().count());
      text.extend(block.chars().take(room));
      cut = true;
      break;
    }
    text.push_str(&block);
  }
  if letters < MIN_LETTERS {
    return Err("This PDF has no words Folio can read. It is probably a scan or made of pictures. Send its pages as pictures to a model that can read pictures.".into());
  }
  Ok(PdfText { text: text.trim().to_string(), pages: total, cut })
}

/// Reads a PDF. Gives up after a while, and never takes the app down with it.
pub fn extract(bytes: Vec<u8>) -> Result<PdfText, String> {
  if bytes.is_empty() {
    return Err("This file is empty.".into());
  }
  if bytes.len() > MAX_PDF_BYTES {
    return Err(format!("This PDF is too large. Folio can read PDF files up to {} MB.", MAX_PDF_BYTES / (1024 * 1024)));
  }
  // Real PDF files say so near the start (a few add junk before it).
  if !bytes[..bytes.len().min(1024)].windows(4).any(|window| window == b"%PDF") {
    return Err("This file is not a PDF.".into());
  }
  let (sender, receiver) = mpsc::channel();
  let spawned = std::thread::Builder::new().name("folio-pdf".into()).stack_size(16 * 1024 * 1024).spawn(move || {
    let _ = sender.send(read_pages(&bytes));
  });
  if spawned.is_err() {
    return Err("Folio could not start reading the PDF. Try again.".into());
  }
  match receiver.recv_timeout(TIME_LIMIT) {
    Ok(pages) => assemble(pages?),
    // The reader is left to finish on its own; its answer is simply not used.
    Err(_) => Err("This PDF is taking too long to read. Try a shorter one, or attach only the pages you need.".into()),
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  /// A one-page PDF with the given lines of text (Helvetica, which every PDF reader knows).
  fn pdf_with(lines: &[&str]) -> Vec<u8> {
    let mut stream = String::from("BT /F1 12 Tf 14 TL 72 720 Td\n");
    for line in lines {
      stream.push_str(&format!("({}) Tj T*\n", line.replace('\\', "\\\\").replace('(', "\\(").replace(')', "\\)")));
    }
    stream.push_str("ET");
    let objects = [
      "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>".to_string(),
      format!("<< /Length {} >>\nstream\n{}\nendstream", stream.len(), stream),
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string(),
    ];
    let mut out = String::from("%PDF-1.4\n");
    let mut offsets = Vec::new();
    for (index, body) in objects.iter().enumerate() {
      offsets.push(out.len());
      out.push_str(&format!("{} 0 obj\n{}\nendobj\n", index + 1, body));
    }
    let xref = out.len();
    out.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1));
    for offset in offsets {
      out.push_str(&format!("{offset:010} 00000 n \n"));
    }
    out.push_str(&format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n", objects.len() + 1, xref));
    out.into_bytes()
  }

  #[test]
  fn reads_the_words_of_a_simple_pdf() {
    let found = extract(pdf_with(&["Hello from Folio", "Second line of the page"])).unwrap();
    assert_eq!(found.pages, 1);
    assert!(!found.cut);
    assert!(found.text.starts_with("[Page 1]"), "{}", found.text);
    assert!(found.text.contains("Hello from Folio"), "{}", found.text);
    assert!(found.text.contains("Second line of the page"), "{}", found.text);
  }

  #[test]
  fn a_pdf_without_words_is_explained_in_plain_words() {
    let error = extract(pdf_with(&[])).unwrap_err();
    assert!(error.contains("no words"), "{error}");
    assert!(error.contains("pictures"), "{error}");
  }

  #[test]
  fn things_that_are_not_pdfs_are_refused_kindly() {
    assert_eq!(extract(Vec::new()).unwrap_err(), "This file is empty.");
    assert_eq!(extract(b"just some text, no pdf here".to_vec()).unwrap_err(), "This file is not a PDF.");
    let broken = extract(b"%PDF-1.4\nthis is not really a pdf at all".to_vec()).unwrap_err();
    assert!(broken.contains("could not read"), "{broken}");
  }

  #[test]
  fn a_huge_file_is_refused_before_it_is_opened() {
    let mut big = b"%PDF-1.4\n".to_vec();
    big.resize(MAX_PDF_BYTES + 1, b' ');
    assert!(extract(big).unwrap_err().contains("too large"));
  }

  #[test]
  fn a_long_book_is_cut_and_says_so() {
    let page = "word ".repeat(2_000);
    let pages: Vec<String> = (0..40).map(|_| page.clone()).collect();
    let found = assemble(pages).unwrap();
    assert!(found.cut);
    assert_eq!(found.pages, 40);
    assert!(found.text.chars().count() <= MAX_CHARACTERS);
  }

  #[test]
  fn tidy_removes_noise_but_keeps_the_words() {
    assert_eq!(tidy("one  \r\n\r\n\r\n\r\ntwo\u{0}\u{7}\n"), "one\n\ntwo");
  }

  #[test]
  fn password_protected_pdfs_get_their_own_message() {
    assert!(plain_error("PDF error: the file is encrypted").contains("password"));
    assert!(plain_error("PDF error: xref table").contains("damaged"));
  }
}
