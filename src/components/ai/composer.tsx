"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type ReactNode } from "react";
import { ArrowUpRight, AudioLines, Brain, ChevronDown, FileText, Image as ImageIcon, Paperclip, Square, X } from "lucide-react";
import { MenuButton, MenuItem, MenuLabel } from "@/components/menu";
import { Spinner } from "@/components/ui";
import { ACCEPT, kindOfFile } from "@/lib/folio-ai/attachment-files";
import { MAX_ATTACHMENTS, type Attachment, type AttachmentKind } from "@/lib/folio-ai/attachments";
import { THINKING_LABELS, type ModelInfo, type ThinkingLevel } from "@/lib/folio-ai/model-info";

interface ComposerProps {
  draft: string;
  maxLength: number;
  placeholder: string;
  /** Typing and attaching are not possible right now. */
  locked: boolean;
  canSend: boolean;
  generating: boolean;
  files: Attachment[];
  reading: boolean;
  info: ModelInfo | null;
  thinking: ThinkingLevel | null;
  modelPicker: ReactNode;
  /** The desktop app reads the words out of a PDF for a model that cannot open PDF files. */
  pdfAsText?: boolean;
  onDraft: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (index: number) => void;
  onThinking: (level: ThinkingLevel | null) => void;
}

const FILE_ICONS: Record<AttachmentKind, typeof FileText> = { image: ImageIcon, pdf: FileText, audio: AudioLines, text: FileText };

/** The message box: attach, type, send; the model and how hard it thinks sit underneath. */
export function Composer(props: ComposerProps) {
  const { draft, maxLength, placeholder, locked, canSend, generating, files, reading, info, thinking, modelPicker } = props;
  const inputRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [dragging, setDragging] = useState(false);
  const takesPictures = Boolean(info?.images);
  const empty = !draft.trim() && !files.length;

  // The box grows with what is typed, up to the height set in folio-ai.css.
  useEffect(() => {
    const box = textRef.current;
    if (!box) return;
    box.style.height = "auto";
    if (draft) box.style.height = `${box.scrollHeight}px`;
  }, [draft]);

  function choose(kind: AttachmentKind) {
    const input = inputRef.current;
    if (!input) return;
    input.accept = ACCEPT[kind];
    input.value = "";
    input.click();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    props.onSend();
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = Array.from(event.clipboardData.files);
    if (!pasted.length) return;
    event.preventDefault();
    props.onAddFiles(pasted);
  }

  function drop(event: DragEvent<HTMLFormElement>) {
    event.preventDefault();
    setDragging(false);
    if (locked) return;
    const dropped = Array.from(event.dataTransfer.files).filter(file => kindOfFile(file) !== null || file.name);
    if (dropped.length) props.onAddFiles(dropped);
  }

  const levels = info?.thinking?.levels ?? [];

  return (
    <div className="fa2-composer-wrap">
      <form
        className={`fa2-composer${dragging ? " is-dragging" : ""}`}
        onSubmit={submit}
        onDragOver={event => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
        onDrop={drop}
      >
        {(files.length > 0 || reading) && (
          <ul className="fa2-files" aria-label="Attached files">
            {files.map((file, index) => {
              const Icon = FILE_ICONS[file.kind];
              return (
                <li key={`${file.name}-${index}`}>
                  {file.kind === "image"
                    // eslint-disable-next-line @next/next/no-img-element -- a preview of the person's own file
                    ? <img src={`data:${file.mime};base64,${file.data}`} alt="" />
                    : <Icon size={15} aria-hidden="true" />}
                  <span>{file.name}</span>
                  <button type="button" aria-label={`Remove ${file.name}`} onClick={() => props.onRemoveFile(index)}><X size={12} /></button>
                </li>
              );
            })}
            {reading && <li role="status"><Spinner size={13} /><span>Adding…</span></li>}
          </ul>
        )}
        <div className="fa2-composer-row">
          <MenuButton
            label="Attach a file"
            trigger={<Paperclip size={17} />}
            triggerClassName="fa2-attach"
            width={232}
            disabled={locked || files.length >= MAX_ATTACHMENTS}
          >
            {close => <>
              <MenuLabel>Attach</MenuLabel>
              {info?.images && <MenuItem icon={<ImageIcon size={14} />} onSelect={() => { close(); choose("image"); }}>Picture</MenuItem>}
              {(info?.pdf || props.pdfAsText) && <MenuItem icon={<FileText size={14} />} onSelect={() => { close(); choose("pdf"); }}>{info?.pdf ? "PDF document" : "PDF document (words only)"}</MenuItem>}
              {info?.audio && <MenuItem icon={<AudioLines size={14} />} onSelect={() => { close(); choose("audio"); }}>Sound clip</MenuItem>}
              <MenuItem icon={<FileText size={14} />} onSelect={() => { close(); choose("text"); }}>Text or code file</MenuItem>
              {!takesPictures && <MenuLabel>This model reads text only</MenuLabel>}
            </>}
          </MenuButton>
          <input ref={inputRef} type="file" multiple hidden aria-hidden="true" tabIndex={-1} onChange={event => { const chosen = Array.from(event.target.files ?? []); if (chosen.length) props.onAddFiles(chosen); }} />
          <label className="sr-only" htmlFor="folio-ai-message">Message Folio AI</label>
          <textarea
            ref={textRef}
            id="folio-ai-message"
            value={draft}
            maxLength={maxLength}
            rows={1}
            disabled={locked}
            placeholder={placeholder}
            onChange={event => props.onDraft(event.target.value)}
            onPaste={paste}
            onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); props.onSend(); } }}
          />
          {generating
            ? <button type="button" className="fa2-send is-stop fa-stop-button" onClick={props.onStop} title="Stop generation"><Square size={12} fill="currentColor" /><span>Stop</span></button>
            : <button type="submit" className="fa2-send fa-send-button" aria-label="Send message" title="Send · Enter" disabled={!canSend || empty || reading}><span>Send</span><ArrowUpRight size={15} aria-hidden="true" /></button>}
        </div>
      </form>
      <div className="fa2-composer-meta">
        {modelPicker}
        {levels.length > 1 && (
          <MenuButton
            label={`Thinking level: ${thinking ? THINKING_LABELS[thinking] : "Auto"}`}
            trigger={<><Brain size={13} aria-hidden="true" /><span>Thinking: {thinking ? THINKING_LABELS[thinking] : "Auto"}</span><ChevronDown size={12} aria-hidden="true" /></>}
            triggerClassName="fa2-pill"
            width={220}
            disabled={generating}
          >
            {close => <>
              <MenuLabel>How hard should it think?</MenuLabel>
              <MenuItem checked={thinking === null} onSelect={() => { close(); props.onThinking(null); }}>Auto</MenuItem>
              {levels.map(level => <MenuItem key={level} checked={thinking === level} onSelect={() => { close(); props.onThinking(level); }}>{THINKING_LABELS[level]}</MenuItem>)}
              <MenuLabel>Harder thinking is slower and can cost more.</MenuLabel>
            </>}
          </MenuButton>
        )}
        {draft.length > maxLength * 0.8 && <span className="fa2-count">{draft.length.toLocaleString()} / {maxLength.toLocaleString()}</span>}
      </div>
    </div>
  );
}
