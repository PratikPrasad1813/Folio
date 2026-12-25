"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import {
  AlertTriangle, CalendarClock, Check, ChevronDown, Clock3, Compass, Copy, Ellipsis, ExternalLink, FileText, GitBranch,
  Info, ListChecks, MessageSquare, PanelLeft, Play, Plus, Rocket, RotateCcw, Settings, ShieldCheck, Square, Trash2, X,
} from "lucide-react";
import { Modal, Spinner } from "@/components/ui";
import { MenuButton, MenuItem, MenuLabel, MenuSeparator } from "@/components/menu";
import { AISettingsModal } from "@/components/ai/ai-settings-modal";
import { Composer } from "@/components/ai/composer";
import { ModelPicker } from "@/components/ai/model-picker";
import { ActionPreviewCard } from "@/components/folio-ai-plan-card";
import { QuestionCard } from "@/components/folio-ai-questions";
import { FolioAIMarkdown } from "@/components/folio-ai-markdown";
import { AIAvatar, AI_POKE_MOODS, type AIAvatarState } from "@/components/folio-ai-mark";
import { desktopApiUrl } from "@/lib/desktop/api-base";
import { isLocalMode } from "@/lib/desktop/local-mode";
import { isDesktopRuntime } from "@/lib/desktop/runtime";
import { FOLIO_AI_CONFIG } from "@/lib/folio-ai/config";
import {
  connectAIProvider,
  getAIProvider,
  getAIProviderState,
  markAIProviderReady,
  resetAIProvider,
} from "@/lib/folio-ai/provider-manager";
import type { AIProvider, ChatMessage } from "@/lib/folio-ai/provider";
import {
  AI_NOTICE_EVENT,
  MissingKeyError,
  currentAIKeyStatus,
  listAIModels,
  saveAIKey,
  type AIKeyStatus,
} from "@/lib/folio-ai/byok-provider";
import { BYOK_PROVIDERS, type BYOKProviderId } from "@/lib/folio-ai/provider-catalog";
import { findListedModel, isThinkingLevel, modelHasGone, type ModelInfo, type ThinkingLevel } from "@/lib/folio-ai/model-info";
import {
  MAX_ATTACHMENTS,
  checkRequestAttachments,
  pickEarlierFiles,
  splitAttachmentNote,
  unsupportedAttachment,
  withAttachmentNote,
  type Attachment,
} from "@/lib/folio-ai/attachments";
import { kindOfFile, readFile, readPdfAsText } from "@/lib/folio-ai/attachment-files";
import { recallFiles, rememberFiles } from "@/lib/folio-ai/attachment-store";
import {
  cancelActiveAITask,
  consumeInterruptedTabTaskIds,
  getAnyActiveTaskSnapshot,
  getLiveTaskForConversation,
  getTaskSnapshotsForConversation,
  isTaskRunningInThisTab,
  retryPendingTaskSync,
  startBackgroundAITask,
  subscribeToTaskRuntime,
} from "@/lib/folio-ai/task-manager";
import { analyseReply, stripProtocolBlocks, type AIQuestion } from "@/lib/folio-ai/intent-pipeline";
import { eventsToUndo, markRemoved } from "@/lib/folio-ai/plan-preview";
import {
  currentDaypart, deriveMood, moodForStyle, nextPokeMood, reactionToPlan, reactionToTask,
  serverDaypart, subscribeToDaypart,
} from "@/lib/folio-ai/mascot-mood";
import {
  ASSISTANT_PRESENTATIONS, ASSISTANT_STYLES,
  type AIActionResult, type AIMessage, type AIPreferences,
  type AITaskRecord, type AITaskStatus, type AssistantPresentation, type AssistantStyle,
} from "@/lib/folio-ai/types";
import { useAiConversations, type AiPersistedMessage } from "@/lib/use-ai-conversations";

/** Where the chat list's open or closed state is remembered on wide screens. */
const HISTORY_KEY = "folio.ai.history-open";
/** Below this width the chat list is a drawer over the chat (keep in step with folio-ai.css). */
const NARROW = "(max-width: 900px)";

const STARTERS = [
  { title: "Plan my week", hint: "Around what’s due", prompt: "Plan my week around what's due.", icon: CalendarClock },
  { title: "Start a project", hint: "Milestones and tasks", prompt: "I want to start a new project. Ask me what it is about, then set up the milestones and tasks.", icon: Rocket },
  { title: "Catch up", hint: "What’s overdue", prompt: "What's overdue right now?", icon: ListChecks },
];

function thinkingKey(provider: BYOKProviderId, model: string): string {
  return `folio.ai.thinking:${provider}:${model}`;
}

function storedThinking(key: string | null): ThinkingLevel | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(key);
    return isThinkingLevel(value) ? value : null;
  } catch {
    return null;
  }
}

function visibleError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Folio AI ran into a problem. Please try again.";
  return message.length > 280 ? `${message.slice(0, 277)}…` : message;
}

const visibleTextCache = new Map<string, string>();
const questionCache = new Map<string, AIQuestion[] | null>();

/** The reply as the person reads it: without the plan or questions blocks. Cached, because every message is read on every repaint. */
function visibleText(content: string): string {
  const cached = visibleTextCache.get(content);
  if (cached !== undefined) return cached;
  const text = stripProtocolBlocks(content);
  if (visibleTextCache.size > 300) visibleTextCache.clear();
  visibleTextCache.set(content, text);
  return text;
}

/** The questions in a finished reply, if it asks any. */
function questionsOf(content: string): AIQuestion[] | null {
  if (questionCache.has(content)) return questionCache.get(content) ?? null;
  const questions = analyseReply(content).questions;
  if (questionCache.size > 100) questionCache.clear();
  questionCache.set(content, questions);
  return questions;
}

function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function initialsOf(name?: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "F";
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}

const STATUS_BADGE_LABELS: Record<AITaskStatus, string> = {
  queued: "Queued",
  running: "Running",
  waiting: "Waiting for review",
  completed: "Completed",
  failed: "Interrupted",
  cancelled: "Cancelled",
};

/** Folio's mark, as the sidebar draws it. */
function BrandMark() {
  return (
    <span className="fa2-brand-mark" aria-hidden="true">
      <svg width="17" height="18" viewBox="0 0 33 35" fill="none">
        <path d="M6 6.5C6 3.46 8.46 1 11.5 1H27v9H15v7H6V6.5Z" fill="currentColor" />
        <path d="M6 17h9v11.5a5.5 5.5 0 0 1-5.5 5.5H6V17Z" fill="currentColor" />
        <path d="M18 13h9v4.5a5.5 5.5 0 0 1-5.5 5.5H18V13Z" fill="#A89AE9" />
      </svg>
    </span>
  );
}

function mapPersistedMessage(message: AiPersistedMessage, taskById: Map<string, AITaskRecord>): AIMessage {
  const matchedTask =
    (message.generationId ? taskById.get(message.generationId) : undefined) ??
    Array.from(taskById.values()).find(
      t =>
        (message.role === "assistant" && t.assistantMessageId === message.id) ||
        (message.role === "user" && t.userMessageId === message.id),
    );

  const isAssistant = message.role === "assistant";
  const content =
    isAssistant &&
    matchedTask?.partialContent &&
    matchedTask.partialContent.length >= message.content.length
      ? matchedTask.partialContent
      : message.content;

  return {
    id: message.id,
    role: message.role,
    content,
    createdAt: new Date(message.createdAt).getTime(),
    generationId: message.generationId ?? matchedTask?.generationId ?? undefined,
    generationStatus: (message.generationStatus as AIMessage["generationStatus"]) ?? undefined,
    taskId: isAssistant ? matchedTask?.id : undefined,
    taskStatus: isAssistant ? matchedTask?.status : undefined,
    stage: isAssistant ? matchedTask?.stage : undefined,
    tokenCount: isAssistant ? matchedTask?.tokenCount : undefined,
    errorMessage: isAssistant ? (matchedTask?.errorMessage ?? undefined) : undefined,
    plan: message.plan ?? matchedTask?.plan ?? null,
    results: message.results ?? matchedTask?.results ?? null,
  };
}

export function FolioAIPanel({ userName }: { userName?: string }) {
  const initialProviderState = getAIProviderState();
  const [modelState, setModelState] = useState<"idle" | "loading" | "ready" | "error">(
    initialProviderState.ready ? "ready" : "loading",
  );
  const [providerLabel, setProviderLabel] = useState<string>(
    () => initialProviderState.provider?.modelName ?? "",
  );
  const [modelError, setModelError] = useState("");
  // The saved keys and the model in use, and what that provider offers right now.
  const [status, setStatus] = useState<AIKeyStatus | null>(() => currentAIKeyStatus());
  const [catalog, setCatalog] = useState<{ provider: BYOKProviderId; list: ModelInfo[] } | null>(null);
  const [thinkingChoice, setThinkingChoice] = useState<{ key: string; level: ThinkingLevel | null } | null>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const filesRef = useRef<Attachment[]>([]);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyToggleRef = useRef<HTMLButtonElement | null>(null);
  const sendingRef = useRef(false);

  const updateFiles = useCallback((next: Attachment[]) => {
    filesRef.current = next;
    setFiles(next);
  }, []);

  const showHistory = useCallback((open: boolean) => {
    setHistoryOpen(open);
    try {
      if (!window.matchMedia(NARROW).matches) window.localStorage.setItem(HISTORY_KEY, open ? "1" : "0");
    } catch {
      // the choice is only a convenience
    }
  }, []);

  useEffect(() => {
    try {
      if (!window.matchMedia(NARROW).matches && window.localStorage.getItem(HISTORY_KEY) === "1") setHistoryOpen(true);
    } catch {
      // storage is optional
    }
  }, []);

  useEffect(() => {
    if (!historyOpen) return;
    const onKey = (event: KeyboardEvent) => {
      // A menu or dialog that is open gets the Escape key first.
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"]')) return;
      showHistory(false);
      historyToggleRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [historyOpen, showHistory]);

  useEffect(() => {
    const onNotice = (event: Event) => setNotice(String((event as CustomEvent).detail ?? ""));
    window.addEventListener(AI_NOTICE_EVENT, onNotice);
    return () => window.removeEventListener(AI_NOTICE_EVENT, onNotice);
  }, []);

  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [tasksById, setTasksById] = useState<Record<string, AITaskRecord>>({});
  const [draft, setDraft] = useState("");
  const [generationError, setGenerationError] = useState("");
  const [copyId, setCopyId] = useState<string | null>(null);
  const [clearConfirm, setClearConfirm] = useState(false);
  const [deleteConversationId, setDeleteConversationId] = useState<string | null>(null);
  const [deletingConversation, setDeletingConversation] = useState(false);
  const [showScrollToLatest, setShowScrollToLatest] = useState(false);
  const [plans, setPlans] = useState<
    Record<
      string,
      {
        actions: { id: string; params: Record<string, unknown> }[];
        status: "pending" | "running" | "done" | "error";
        results?: AIActionResult[];
        undoError?: string;
      }
    >
  >({});
  const [runningPlan, setRunningPlan] = useState<string | null>(null);
  const [undoingPlan, setUndoingPlan] = useState<string | null>(null);
  const history = useAiConversations();
  const [, setHistoryLoading] = useState(false);
  const loadedConversation = useRef<string | null>(null);
  const activeConversationIdRef = useRef<string | null>(history.activeId);

  useEffect(() => {
    activeConversationIdRef.current = history.activeId;
  }, [history.activeId]);
  const [runtimeTick, setRuntimeTick] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Names of the things in the workspace (id → name), only so a plan can say "Finish chapter 3" instead of showing an id.
  const [nameRecord, setNameRecord] = useState<Record<string, string>>({});
  const itemNames = useMemo(() => new Map(Object.entries(nameRecord)), [nameRecord]);
  const [prefs, setPrefs] = useState<AIPreferences | null>(null);
  const [prefsInitialized, setPrefsInitialized] = useState(false);
  const [, setPrefsLoading] = useState(true);
  const [prefsError, setPrefsError] = useState("");
  const [onboarding, setOnboarding] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const providerRef = useRef<AIProvider | null>(initialProviderState.provider);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const messagesRef = useRef(messages);
  const mountedRef = useRef(true);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // The mascot's short-lived reactions (happy after a reply, sad after a failure, …).
  const [reaction, setReaction] = useState<AIAvatarState | null>(null);
  const reactionTimerRef = useRef<number | null>(null);
  const lastPokeRef = useRef<AIAvatarState | null>(null);
  const seenTaskStatusRef = useRef<Map<string, AITaskStatus>>(new Map());
  const daypart = useSyncExternalStore(subscribeToDaypart, currentDaypart, serverDaypart);

  const showReaction = useCallback((mood: AIAvatarState, milliseconds = 2600) => {
    if (reactionTimerRef.current !== null) window.clearTimeout(reactionTimerRef.current);
    setReaction(mood);
    reactionTimerRef.current = window.setTimeout(() => {
      reactionTimerRef.current = null;
      setReaction(null);
    }, milliseconds);
  }, []);

  useEffect(() => () => {
    if (reactionTimerRef.current !== null) window.clearTimeout(reactionTimerRef.current);
  }, []);

  // Subscribe to module-level background task runtime so navigating away from /ai
  // and returning immediately reconnects to any running or recently completed task.
  // The same updates tell the mascot when a task has just stopped working.
  useEffect(() => {
    return subscribeToTaskRuntime(() => {
      setRuntimeTick(tick => tick + 1);
      const seen = seenTaskStatusRef.current;
      for (const snapshot of getTaskSnapshotsForConversation(activeConversationIdRef.current)) {
        const { id, status, plan } = snapshot.task;
        const before = seen.get(id);
        seen.set(id, status);
        if (before !== "queued" && before !== "running") continue;
        const mood = reactionToTask(status, Boolean(plan));
        if (mood) showReaction(mood);
      }
    });
  }, [showReaction]);

  const liveSnapshot = useMemo(() => {
    void runtimeTick;
    return getLiveTaskForConversation(history.activeId) ?? getAnyActiveTaskSnapshot();
  }, [history.activeId, runtimeTick]);

  // Active task for the current conversation (either live in this tab or persisted in DB)
  const activeConversationTask = useMemo<AITaskRecord | null>(() => {
    if (
      liveSnapshot &&
      (!history.activeId || liveSnapshot.task.conversationId === history.activeId)
    ) {
      return liveSnapshot.task;
    }
    const allTasks = Object.values(tasksById);
    if (!allTasks.length) return null;
    const runningOrQueued = allTasks.find(t => t.status === "queued" || t.status === "running");
    if (runningOrQueued) return runningOrQueued;
    return allTasks[allTasks.length - 1] ?? null;
  }, [liveSnapshot, history.activeId, tasksById]);

  const generating =
    activeConversationTask?.status === "queued" || activeConversationTask?.status === "running";
  const pendingSyncTask = liveSnapshot?.syncPending ? liveSnapshot.task : null;

  // Keep a live 1-second elapsed timer while a task is queued or running
  useEffect(() => {
    if (!generating || !activeConversationTask) {
      setElapsedSeconds(0);
      return;
    }
    const startedMs =
      liveSnapshot?.startedAtMs ?? new Date(activeConversationTask.startedAt).getTime();
    const updateElapsed = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedMs) / 1000)));
    };
    updateElapsed();
    const interval = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(interval);
  }, [generating, activeConversationTask, liveSnapshot]);

  // Reflect all in-memory task snapshots for the active conversation into messages & plans
  useEffect(() => {
    const convId = activeConversationIdRef.current ?? history.activeId;
    const snapshots = getTaskSnapshotsForConversation(convId);
    if (!snapshots.length) return;

    setTasksById(prev => {
      const next = { ...prev };
      for (const s of snapshots) next[s.task.id] = s.task;
      return next;
    });

    setMessages(current => {
      let next = [...current];
      for (const snap of snapshots) {
        const { task, userMessageId, assistantMessageId } = snap;
        const hasUser = next.some(
          m =>
            m.id === userMessageId ||
            (m.role === "user" && m.generationId === task.generationId),
        );
        const hasAssistant = next.some(
          m =>
            m.id === assistantMessageId ||
            m.taskId === task.id ||
            (m.role === "assistant" && m.generationId === task.generationId),
        );

        if (!hasUser) {
          next.push({
            id: userMessageId,
            role: "user",
            content: task.prompt,
            createdAt: new Date(task.startedAt).getTime(),
            generationId: task.generationId,
          });
        }
        const mappedGenStatus: AIMessage["generationStatus"] =
          task.status === "completed" || task.status === "waiting"
            ? "complete"
            : task.status === "cancelled"
              ? "cancelled"
              : task.status === "failed"
                ? "error"
                : undefined;

        if (!hasAssistant) {
          next.push({
            id: assistantMessageId,
            role: "assistant",
            content: task.partialContent,
            createdAt: new Date(task.startedAt).getTime() + 1,
            generationId: task.generationId,
            generationStatus: mappedGenStatus,
            taskId: task.id,
            taskStatus: task.status,
            stage: task.stage,
            tokenCount: task.tokenCount,
            errorMessage: task.errorMessage ?? undefined,
            plan: task.plan,
            results: task.results,
          });
        } else {
          next = next.map(msg => {
            if (
              msg.id === assistantMessageId ||
              msg.taskId === task.id ||
              (msg.role === "assistant" && msg.generationId === task.generationId)
            ) {
              return {
                ...msg,
                content: task.partialContent,
                generationId: task.generationId,
                generationStatus: mappedGenStatus,
                taskId: task.id,
                taskStatus: task.status,
                stage: task.stage,
                tokenCount: task.tokenCount,
                errorMessage: task.errorMessage ?? undefined,
                plan: task.plan,
                results: task.results,
              };
            }
            return msg;
          });
        }
      }
      return next.slice(-FOLIO_AI_CONFIG.historyMessageLimit);
    });

    for (const snap of snapshots) {
      const { task, assistantMessageId } = snap;
      if (task.plan?.actions?.length) {
        setPlans(prev => {
          const existing = prev[assistantMessageId];
          if (existing && (existing.status === "running" || existing.status === "done")) {
            return prev;
          }
          return {
            ...prev,
            [assistantMessageId]: {
              actions: task.plan!.actions,
              status: task.results?.length ? "done" : "pending",
              results: task.results ?? undefined,
            },
          };
        });
      }
    }
  }, [liveSnapshot, runtimeTick, history.activeId]);

  const loadWorkspaceNames = useCallback(async () => {
    try {
      const response = await fetch("/api/workspace", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      if (!mountedRef.current) return;
      const next: Record<string, string> = {};
      for (const list of [data.projects, data.tasks, data.milestones, data.ideas, data.subtasks] as unknown[]) {
        if (!Array.isArray(list)) continue;
        for (const item of list as { id?: unknown; name?: unknown; title?: unknown }[]) {
          const label = typeof item?.title === "string" ? item.title : typeof item?.name === "string" ? item.name : "";
          if (typeof item?.id === "string" && label) next[item.id] = label;
        }
      }
      setNameRecord(next);
    } catch {
      // names are only a convenience for the plan preview
    }
  }, []);

  const refreshPreferences = useCallback(async () => {
    try {
      const response = await fetch("/api/ai/preferences", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Couldn’t load assistant preferences.");
      if (mountedRef.current) {
        setPrefs(body.preferences);
        setPrefsInitialized(Boolean(body.initialized));
        setOnboarding(!body.initialized);
      }
      return body.preferences as AIPreferences;
    } catch (error) {
      if (mountedRef.current) setPrefsError(visibleError(error));
      throw error;
    } finally { if (mountedRef.current) setPrefsLoading(false); }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void refreshPreferences().catch(() => {});
    void loadWorkspaceNames().catch(() => {});
    const onSync = () => { void loadWorkspaceNames().catch(() => {}); };
    window.addEventListener("folio:workspace-sync", onSync);

    const currentProviderState = getAIProviderState();
    if (currentProviderState.ready && currentProviderState.provider) {
      providerRef.current = currentProviderState.provider;
      setModelState("ready");
    } else {
      void connectToAI();
    }

    return () => {
      // Do NOT abort running background tasks on unmount so navigating away from
      // /ai and returning keeps long-running tasks alive.
      mountedRef.current = false;
      window.removeEventListener("folio:workspace-sync", onSync);
    };
  }, [refreshPreferences, loadWorkspaceNames]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (container && stickToBottomRef.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages, generating]);

  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);

  const active = status?.active ?? null;
  const provider = active ? BYOK_PROVIDERS[active.provider] : null;
  const keyStamp = status?.keys.find(key => key.provider === active?.provider)?.updatedAt;
  const activeProvider = active?.provider;

  // The provider's own list says which models exist today. The chat works without it.
  useEffect(() => {
    if (!activeProvider || modelState !== "ready") return;
    let cancelled = false;
    listAIModels({ provider: activeProvider })
      .then(list => { if (!cancelled) setCatalog({ provider: activeProvider, list }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeProvider, keyStamp, modelState]);

  const listed = active && catalog?.provider === active.provider ? catalog.list : [];
  const fromList = active ? findListedModel(listed, active.model) : undefined;
  // What the model can do decides which options appear (files, thinking levels).
  const info: ModelInfo | null = fromList?.described ? fromList : active?.info?.described ? active.info : fromList ?? active?.info ?? null;
  const modelLabel = info?.described ? info.label : active?.model ?? "";
  const gone = active ? modelHasGone(listed, active.model) : false;
  const replacement = gone && provider ? findListedModel(listed, provider.defaultModel) : undefined;

  const levelKey = active ? thinkingKey(active.provider, active.model) : null;
  const wantedLevel = thinkingChoice && thinkingChoice.key === levelKey ? thinkingChoice.level : storedThinking(levelKey);
  const thinking = wantedLevel && info?.thinking?.levels.includes(wantedLevel) ? wantedLevel : null;

  function chooseThinking(level: ThinkingLevel | null) {
    if (!levelKey) return;
    setThinkingChoice({ key: levelKey, level });
    try {
      if (level) window.localStorage.setItem(levelKey, level);
      else window.localStorage.removeItem(levelKey);
    } catch {
      // remembered for this visit only
    }
  }

  async function pickModel(nextProvider: BYOKProviderId, model: string) {
    setNotice("");
    setGenerationError("");
    setModelState("loading");
    try {
      setStatus(await saveAIKey({ provider: nextProvider, model, makeActive: true }));
    } catch (error) {
      setModelState(providerRef.current ? "ready" : "error");
      setGenerationError(visibleError(error));
      return;
    }
    resetAIProvider();
    providerRef.current = null;
    await connectToAI();
  }

  async function addFiles(chosen: File[]) {
    setGenerationError("");
    setReading(true);
    for (const file of chosen) {
      try {
        if (filesRef.current.length >= MAX_ATTACHMENTS) throw new Error(`Attach no more than ${MAX_ATTACHMENTS} files to one message.`);
        const kind = kindOfFile(file);
        // The desktop app reads the words out of a PDF itself when the model cannot open PDF files.
        const readsWords = kind === "pdf" && pdfAsText;
        const problem = kind && !readsWords ? unsupportedAttachment(kind, info) : null;
        if (problem) throw new Error(problem);
        let added: Attachment;
        if (readsWords) {
          const read = await readPdfAsText(file);
          added = read.attachment;
          if (read.note) setNotice(read.note);
        } else {
          added = await readFile(file);
        }
        const next = [...filesRef.current, added];
        checkRequestAttachments(next);
        updateFiles(next);
      } catch (error) {
        setGenerationError(visibleError(error));
      }
    }
    setReading(false);
  }

  const pdfAsText = isDesktopRuntime() && info !== null && !info.pdf;
  const replying = generating && (activeConversationTask?.partialContent ?? "").trim().length > 0;
  const assistantState: AIAvatarState = deriveMood({
    reaction,
    generating,
    replying,
    runningPlan: Boolean(runningPlan),
    connection: modelState,
    draftLength: draft.length,
    maxInputCharacters: FOLIO_AI_CONFIG.maxInputCharacters,
    daypart,
  });

  // "Explore Folio AI" opens the Folio AI chapter of the docs. On the web the link opens it in a
  // new tab (so the chat stays where it is); the desktop app has no docs pages inside it, so it
  // opens the same page of the Folio website in the normal browser.
  function openFolioAIDocs(event: MouseEvent<HTMLAnchorElement>) {
    if (!isDesktopRuntime()) return;
    event.preventDefault();
    void import("@tauri-apps/plugin-opener")
      .then(({ openUrl }) => openUrl(desktopApiUrl("/docs/ai")))
      .catch(() => setGenerationError("Folio couldn’t open your browser. Open folio-management-studio.vercel.app/docs/ai yourself."));
  }

  // Tapping the mascot on the home screen makes it react with a random feeling.
  function pokeMascot() {
    if (generating || runningPlan) return;
    const mood = nextPokeMood(AI_POKE_MOODS, lastPokeRef.current, Math.random());
    lastPokeRef.current = mood;
    showReaction(mood, 2400);
  }

  async function connectToAI() {
    setModelState("loading");
    setModelError("");
    try {
      const provider = await connectAIProvider();
      providerRef.current = provider;
      await provider.initialize(() => {});
      markAIProviderReady(true);
      if (mountedRef.current) {
        setModelState("ready");
        setProviderLabel(provider.modelName);
      }
    } catch (error) {
      markAIProviderReady(false);
      console.error("Folio AI could not connect to the configured AI provider:", error);
      if (mountedRef.current) {
        setModelError(error instanceof MissingKeyError ? error.message : visibleError(error));
        setModelState("error");
      }
    } finally {
      if (mountedRef.current) setStatus(currentAIKeyStatus());
    }
  }

  async function saveIdentity(next: AIPreferences) {
    try {
      // Only what this form edits is sent, so it never undoes a choice made elsewhere (such as the calendar permission).
      const identity = { assistantName: next.assistantName, presentation: next.presentation, style: next.style };
      const response = await fetch("/api/ai/preferences", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(identity) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Couldn’t save assistant preferences.");
      setPrefs(body.preferences); setPrefsInitialized(true); setOnboarding(false); setPrefsError("");
    } catch (error) { setPrefsError(visibleError(error)); }
  }

  async function retryPendingSave() {
    if (!pendingSyncTask) return;
    try {
      await retryPendingTaskSync(pendingSyncTask.id);
      setGenerationError("");
    } catch (error) {
      setGenerationError(`Your response still hasn’t been saved to your account: ${visibleError(error)}`);
    }
  }

  /**
   * The chat history sent with a new message. Folio AI's own instructions and a fresh snapshot of the
   * workspace are added by the server (so every app version and device gives the same answers); this is
   * only what was said in this conversation, newest last, within a sensible size. Files attached to
   * earlier messages go again when this device still has them, so follow-up questions work.
   */
  async function makeContext(historyList: AIMessage[], newest: string, newestFiles: Attachment[]): Promise<ChatMessage[]> {
    const clean = historyList
      .filter(message => message.generationStatus !== "error" && message.content.trim())
      .slice(-FOLIO_AI_CONFIG.maxContextMessages);
    const collected: AIMessage[] = [];
    let budget = Math.max(0, FOLIO_AI_CONFIG.maxContextCharacters - newest.length);
    for (let i = clean.length - 1; i >= 0 && budget > 0; i--) {
      const message = clean[i];
      const text = message.content.slice(-budget);
      collected.unshift({ ...message, content: text });
      budget -= text.length;
    }
    const withFiles = collected.filter(message => message.role === "user" && splitAttachmentNote(message.content).names.length);
    const remembered = await recallFiles(withFiles.map(message => message.id));
    const earlier = [...withFiles].reverse().flatMap(message => {
      const found = remembered.get(message.id);
      return found ? [{ id: message.id, files: found }] : [];
    });
    const again = pickEarlierFiles(newestFiles, earlier, info);
    return [
      ...collected.map(message => {
        const attachments = again.get(message.id);
        return { role: message.role, content: message.content, ...(attachments ? { attachments } : {}) };
      }),
      { role: "user", content: newest, ...(newestFiles.length ? { attachments: newestFiles } : {}) },
    ];
  }

  /** Takes back the calendar events a plan added. It is the person's own click, so it does not go through the AI. */
  async function undoCalendarEvents(messageId: string) {
    const results = plans[messageId]?.results;
    const added = eventsToUndo(results);
    if (!results || !added.length || undoingPlan || runningPlan) return;
    setUndoingPlan(messageId);
    setPlans(current => ({ ...current, [messageId]: { ...current[messageId], undoError: undefined } }));
    const taskId = messagesRef.current.find(m => m.id === messageId)?.taskId;
    const removed: number[] = [];
    let problem = "";
    try {
      for (const event of added) {
        try {
          const response = await fetch(`/api/integrations/google/events/${encodeURIComponent(event.id)}`, { method: "DELETE" });
          // "Not found" or "gone" means it was already deleted in Google Calendar, which is what Undo wants.
          if (response.ok || response.status === 404 || response.status === 410) removed.push(event.index);
          else problem = (await response.json().catch(() => null))?.error || "Google Calendar did not remove the event.";
        } catch {
          problem = "Folio could not reach Google Calendar. Check your internet connection.";
        }
      }
      const next = markRemoved(results, removed);
      const left = added.length - removed.length;
      const undoError = left ? `${left === 1 ? "One event is" : `${left} events are`} still in your calendar. ${problem} Try Undo again, or delete ${left === 1 ? "it" : "them"} in Google Calendar.` : undefined;
      setPlans(current => ({ ...current, [messageId]: { ...current[messageId], results: next, undoError } }));
      if (!removed.length) return;
      setMessages(current => current.map(m => (m.id === messageId ? { ...m, results: next } : m)));
      window.dispatchEvent(new CustomEvent("folio:workspace-sync"));

      if (taskId) {
        await fetch(`/api/ai/tasks/${encodeURIComponent(taskId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ results: next }),
        }).catch(() => {});
      }
      // Said in the chat too, so Folio AI knows the events are gone when the person asks again.
      const noteContent = `I removed ${removed.length === 1 ? "the event" : `${removed.length} events`} this plan had added to your Google Calendar.`;
      const note: AIMessage = { id: crypto.randomUUID(), role: "assistant", content: noteContent, createdAt: Date.now(), generationStatus: "complete" };
      setMessages(current => [...current, note]);
      if (history.activeId) {
        void history.append(history.activeId, [
          { id: note.id, role: "assistant", content: noteContent, generationStatus: "complete" },
        ]).catch(() => {});
      }
    } finally {
      setUndoingPlan(null);
    }
  }

  async function executePlan(messageId: string, actions: { id: string; params: Record<string, unknown> }[]) {
    if (runningPlan) return;
    setRunningPlan(messageId);
    setPlans(current => ({ ...current, [messageId]: { ...current[messageId], status: "running" } }));
    const targetMsg = messagesRef.current.find(m => m.id === messageId);
    try {
      const response = await fetch("/api/ai/actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actions, confirm: true }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Folio AI could not execute that action.");
      const results = body.results as AIActionResult[];
      const okCount = results.filter(result => result.ok).length;
      showReaction(reactionToPlan(okCount, results.length), 3200);
      setPlans(current => ({ ...current, [messageId]: { ...current[messageId], status: "done", results } }));

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("folio:workspace-sync"));
        window.dispatchEvent(new CustomEvent("folio:notifications-sync"));
      }
      void loadWorkspaceNames().catch(() => {});

      if (targetMsg?.taskId) {
        await fetch(`/api/ai/tasks/${encodeURIComponent(targetMsg.taskId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "completed",
            stage: "Completed · actions executed",
            results,
          }),
        }).catch(() => {});
      }

      const failed = results.filter(result => !result.ok);
      const noteContent = failed.length === 0
        ? `Done. Here is what I set up:\n${results.map(result => `- ${result.summary}`).join("\n")}`
        : `I finished ${okCount} of ${results.length} steps.\n${results.filter(result => result.ok).map(result => `- ${result.summary}`).join("\n")}${okCount ? "\n\n" : ""}These did not work:\n${failed.map(result => `- ${result.summary}${result.error && !result.summary.includes(result.error) ? ` ${result.error}` : ""}`).join("\n")}\n\nSay the word and I will try the missing steps again.`;
      const note: AIMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: noteContent,
        createdAt: Date.now(),
        generationStatus: "complete",
      };
      setMessages(current => [...current, note]);
      if (history.activeId) {
        void history.append(history.activeId, [
          { id: note.id, role: "assistant", content: noteContent, generationStatus: "complete" },
        ]).catch(() => {});
      }
    } catch (error) {
      setPlans(current => ({ ...current, [messageId]: { ...current[messageId], status: "error" } }));
      setGenerationError(visibleError(error));
      showReaction("sad", 3200);
    } finally {
      setRunningPlan(null);
    }
  }

  /** Sends what is in the message box, or `raw` (a starter card or an answer), or runs a task again. */
  async function sendMessage(raw?: string, resumeOptions?: { task: AITaskRecord; keepPartial: boolean }) {
    const fromBox = raw === undefined && !resumeOptions;
    const typed = (resumeOptions ? resumeOptions.task.prompt : raw ?? draft).trim();
    const attached = fromBox ? filesRef.current : [];
    if ((!typed && !attached.length) || generating || Boolean(pendingSyncTask) || runningPlan || sendingRef.current || reading) return;
    const prompt = resumeOptions ? typed : withAttachmentNote(typed || "Look at the attached file.", attached.map(file => file.name));
    if (prompt.length > FOLIO_AI_CONFIG.maxInputCharacters) {
      setGenerationError(`This message is too long. Split it into parts of ${FOLIO_AI_CONFIG.maxInputCharacters.toLocaleString()} characters or less.`);
      return;
    }
    if (modelState !== "ready") {
      setGenerationError(modelError || "Your assistant is still connecting. Try again in a moment.");
      return;
    }
    const blocked = attached.map(file => unsupportedAttachment(file.kind, info)).find(Boolean);
    if (blocked) {
      setGenerationError(blocked);
      return;
    }

    sendingRef.current = true;
    setGenerationError("");
    setNotice("");
    const boxText = draft;
    if (fromBox) {
      setDraft("");
      updateFiles([]);
    }

    try {
      let sending = attached;
      if (resumeOptions && splitAttachmentNote(prompt).names.length) {
        const id = resumeOptions.task.userMessageId;
        sending = (id ? (await recallFiles([id])).get(id) : undefined) ?? [];
        if (!sending.length) throw new Error("The files attached to this message are no longer on this device. Attach them again and send a new message.");
      }
      // A task that is run again must not repeat its own question or half-written answer in the history.
      const priorMessages = resumeOptions
        ? messagesRef.current.filter(
            m => m.id !== resumeOptions.task.assistantMessageId && m.id !== resumeOptions.task.userMessageId && m.taskId !== resumeOptions.task.id,
          )
        : messagesRef.current;
      const contextMessages = await makeContext(priorMessages, prompt, sending);
      const provider = providerRef.current ?? getAIProvider();

      stickToBottomRef.current = true;
      const started = await startBackgroundAITask({
        prompt,
        conversationId:
          resumeOptions?.task.conversationId ??
          activeConversationIdRef.current ??
          history.activeId,
        modelId: provider.modelId,
        provider,
        contextMessages,
        thinking: thinking ? { level: thinking, ...(info?.thinking?.budget ? { budget: true } : {}) } : undefined,
        resumeTask: resumeOptions?.task ?? null,
        keepPartial: resumeOptions?.keepPartial ?? false,
        onConversationCreated: conv => {
          loadedConversation.current = conv.id;
          activeConversationIdRef.current = conv.id;
          history.upsertConversation(conv);
        },
      });
      void rememberFiles(started.userMessageId, sending);
      setTasksById(prev => ({ ...prev, [started.task.id]: started.task }));
    } catch (error) {
      setGenerationError(visibleError(error));
      // Nothing was sent, so put the message back where it can be tried again.
      if (fromBox) {
        setDraft(current => current || boxText);
        if (!filesRef.current.length) updateFiles(attached);
      }
    } finally {
      sendingRef.current = false;
    }
  }

  async function stopGeneration() {
    await cancelActiveAITask(activeConversationTask?.id);
  }

  async function startNewConversation() {
    if (generating) {
      await cancelActiveAITask(activeConversationTask?.id);
    }
    setMessages([]);
    messagesRef.current = [];
    setTasksById({});
    setPlans({});
    setDraft("");
    updateFiles([]);
    setNotice("");
    setGenerationError("");
    loadedConversation.current = null;
    activeConversationIdRef.current = null;
    const created = await history.create();
    if (created) {
      loadedConversation.current = created.id;
      activeConversationIdRef.current = created.id;
    }
  }

  async function branchConversation(id: string) {
    if (generating || pendingSyncTask || runningPlan) return;
    loadedConversation.current = null;
    await history.branch(id);
  }

  async function deleteConversation() {
    if (!deleteConversationId || deletingConversation) return;
    const id = deleteConversationId;
    const wasActive = id === history.activeId;
    const hasOtherConversation = history.conversations.some(conversation => conversation.id !== id);
    setDeletingConversation(true);
    const deleted = await history.remove(id);
    setDeletingConversation(false);
    if (!deleted) return;
    setDeleteConversationId(null);
    if (!wasActive) return;
    setMessages([]);
    messagesRef.current = [];
    setTasksById({});
    setPlans({});
    setDraft("");
    updateFiles([]);
    setNotice("");
    setGenerationError("");
    loadedConversation.current = null;
    activeConversationIdRef.current = null;
    if (!hasOtherConversation) await history.create();
  }

  async function copyMessage(message: AIMessage) {
    try {
      await navigator.clipboard.writeText(visibleText(message.content));
      setCopyId(message.id);
      window.setTimeout(() => setCopyId(null), 1500);
    } catch {
      setGenerationError("Clipboard access is unavailable in this browser. Select and copy the response text instead.");
    }
  }

  const activeConversationId = history.activeId;
  const loadConversation = history.load;

  // Load persisted history and tasks for the active conversation.
  useEffect(() => {
    if (!activeConversationId || loadedConversation.current === activeConversationId) return;
    let cancelled = false;
    setHistoryLoading(true);

    // Detect if this tab had a running worker that was killed by a full page reload
    const interruptedIds = consumeInterruptedTabTaskIds();

    void loadConversation(activeConversationId, interruptedIds).then(result => {
      if (cancelled || !result) return;
      loadedConversation.current = activeConversationId;
      const taskMap = new Map<string, AITaskRecord>();
      const taskRecordMap: Record<string, AITaskRecord> = {};
      for (const task of result.tasks ?? []) {
        taskMap.set(task.generationId, task);
        taskRecordMap[task.id] = task;
      }

      // Overlay any live in-memory task running in this tab
      const live = getLiveTaskForConversation(result.conversation.id);
      if (live) {
        taskMap.set(live.task.generationId, live.task);
        taskRecordMap[live.task.id] = live.task;
      }

      setTasksById(taskRecordMap);

      const restored: AIMessage[] = result.messages.map(m => mapPersistedMessage(m, taskMap));
      setMessages(restored);
      messagesRef.current = restored;

      const restoredPlans: Record<
        string,
        {
          actions: { id: string; params: Record<string, unknown> }[];
          status: "pending" | "running" | "done" | "error";
          results?: AIActionResult[];
        }
      > = {};
      for (const message of restored) {
        if (message.role === "assistant" && message.plan?.actions?.length) {
          restoredPlans[message.id] = {
            actions: message.plan.actions,
            status: message.results?.length ? "done" : "pending",
            results: message.results ?? undefined,
          };
        }
      }
      setPlans(restoredPlans);
      setHistoryLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeConversationId, loadConversation]);

  // If a task in the active conversation is queued/running in another tab or
  // background runner (not in this tab's memory), poll its status so the UI
  // stays live and detects completion or stale worker interruption.
  useEffect(() => {
    if (!history.activeId || !activeConversationTask) return;
    if (
      activeConversationTask.status !== "queued" &&
      activeConversationTask.status !== "running"
    ) {
      return;
    }
    if (isTaskRunningInThisTab(activeConversationTask.id)) {
      return;
    }

    const poll = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/ai/tasks/${encodeURIComponent(activeConversationTask.id)}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const body = (await res.json()) as { task?: AITaskRecord };
        if (!body.task || !mountedRef.current) return;
        const updatedTask = body.task;
        setTasksById(prev => ({ ...prev, [updatedTask.id]: updatedTask }));
        setMessages(current =>
          current.map(msg => {
            if (
              msg.id === updatedTask.assistantMessageId ||
              msg.taskId === updatedTask.id ||
              (msg.role === "assistant" && msg.generationId === updatedTask.generationId)
            ) {
              return {
                ...msg,
                content: updatedTask.partialContent,
                taskStatus: updatedTask.status,
                stage: updatedTask.stage,
                tokenCount: updatedTask.tokenCount,
                errorMessage: updatedTask.errorMessage ?? undefined,
                generationStatus:
                  updatedTask.status === "completed" || updatedTask.status === "waiting"
                    ? "complete"
                    : updatedTask.status === "cancelled"
                      ? "cancelled"
                      : updatedTask.status === "failed"
                        ? "error"
                        : undefined,
                plan: updatedTask.plan,
                results: updatedTask.results,
              };
            }
            return msg;
          }),
        );
      } catch {
        // ignore transient poll error
      }
    }, 2000);

    return () => window.clearInterval(poll);
  }, [history.activeId, activeConversationTask]);

  const reassuranceText = useMemo(() => {
    if (!generating) return null;
    if (elapsedSeconds >= 180) {
      return "Your assistant is still working. Your response is saved as it arrives, and you can stop generation at any time.";
    }
    if (elapsedSeconds >= 20) {
      return "Your assistant is working through your request. You can stop it at any time.";
    }
    return null;
  }, [generating, elapsedSeconds]);

  const displayName = userName?.trim().split(/\s+/)[0] ?? "";
  const assistantName = prefs?.assistantName?.trim() || "Folio AI";
  const busy = generating || Boolean(pendingSyncTask) || Boolean(runningPlan);
  const local = isLocalMode();
  const connection = modelState === "ready" ? providerLabel : modelState === "error" ? "AI connection needs attention" : "Connecting to your AI provider…";
  const errorText = generationError || history.error
    || (pendingSyncTask ? "Your response is ready, but it hasn’t been saved to your account yet. Retry saving when you’re online." : "");

  function openConversation(id: string) {
    if (id !== history.activeId) {
      loadedConversation.current = null;
      history.setActiveId(id);
    }
    if (window.matchMedia(NARROW).matches) showHistory(false);
  }

  function toggleHistory(button: HTMLButtonElement) {
    historyToggleRef.current = button;
    showHistory(!historyOpen);
  }

  const historyButton = (className: string) => (
    <button type="button" className={className} aria-label="Chats" title={historyOpen ? "Hide chats" : "Show chats"} aria-expanded={historyOpen} aria-controls={historyOpen ? "fa2-history" : undefined} onClick={event => toggleHistory(event.currentTarget)}>
      <PanelLeft size={16} />
    </button>
  );
  const settingsButton = (className: string) => (
    <button type="button" className={className} aria-label="AI settings" title="AI providers and keys" onClick={() => setAiSettingsOpen(true)}>
      <Settings size={17} />
    </button>
  );

  return (
    <section className="folio-ai-page fa2" aria-label="Folio AI workspace assistant" data-history={historyOpen ? "open" : "closed"}>
      {historyOpen && <button type="button" className="fa2-scrim" aria-label="Close chats" tabIndex={-1} onClick={() => showHistory(false)} />}
      {historyOpen && (
        <aside className="fa2-history" id="fa2-history" aria-label="Conversation navigation">
          <div className="fa2-history-head">
            <h2>Chats</h2>
            <button type="button" className="fa2-round is-small" aria-label="Hide chats" onClick={() => { showHistory(false); historyToggleRef.current?.focus(); }}><X size={14} /></button>
          </div>
          <button type="button" className="fa-new-conversation" disabled={busy} onClick={() => { if (messages.length) setClearConfirm(true); else showHistory(false); }}>
            <Plus size={15} />New chat
          </button>
          <nav className="fa-history-list" aria-label="Recent conversations">
            {history.conversations.length ? history.conversations.map(conversation => (
              <div className="fa-history-row" key={conversation.id}>
                <button
                  type="button"
                  className={`fa-history-item${conversation.id === history.activeId ? " is-active" : ""}`}
                  title={conversation.title}
                  aria-current={conversation.id === history.activeId ? "true" : undefined}
                  disabled={busy}
                  onClick={() => openConversation(conversation.id)}
                >
                  <MessageSquare size={13} /><span>{conversation.title || "New conversation"}</span>
                </button>
                <MenuButton
                  label={`Actions for ${conversation.title || "New conversation"}`}
                  trigger={<Ellipsis size={15} />}
                  triggerClassName="fa-history-menu-trigger"
                  width={196}
                  disabled={busy}
                >
                  {close => <>
                    <MenuLabel>{conversation.title || "Conversation"}</MenuLabel>
                    <MenuItem icon={<GitBranch size={14} />} onSelect={() => { close(); void branchConversation(conversation.id); }}>Branch into new chat</MenuItem>
                    <MenuSeparator />
                    <MenuItem icon={<Trash2 size={14} />} danger onSelect={() => { close(); setDeleteConversationId(conversation.id); }}>Delete conversation</MenuItem>
                  </>}
                </MenuButton>
              </div>
            )) : <p className="fa-history-empty">{history.loading ? "Loading your conversations…" : "Your conversations will appear here."}</p>}
          </nav>
          <a className="fa-side-nav-item" href="/docs/ai" target="_blank" rel="noopener noreferrer" onClick={openFolioAIDocs}><Compass size={15} /><span>Explore Folio AI</span><ExternalLink size={12} className="fa-side-nav-ext" aria-hidden="true" /></a>
        </aside>
      )}

      <div className="fa2-stage">
        <header className="fa2-top">
          <div className="fa-model-state fa2-brand">
            <BrandMark />
            <div>
              <h1>Folio AI</h1>
              <small>{assistantName === "Folio AI" ? connection : `${assistantName} · ${connection}`}</small>
            </div>
          </div>
          <div className="fa2-top-actions">
            {historyButton("fa2-round fa2-narrow-only")}
            {settingsButton("fa2-round fa2-narrow-only")}
            {messages.length > 0 && <button type="button" className="fa2-round" aria-label="New chat" title="New chat" disabled={busy} onClick={() => setClearConfirm(true)}><Plus size={17} /></button>}
            <button type="button" className="fa2-round fa2-me" aria-label="Assistant preferences" title="Assistant preferences" disabled={!prefs} onClick={() => setSettingsOpen(true)}>{initialsOf(userName)}</button>
          </div>
        </header>

        {modelError && (
          <div className="fa-alert is-error" role="alert">
            <AlertTriangle size={16} />
            <span>{modelError}</span>
            <button type="button" className="pj-btn is-secondary is-sm" onClick={() => setAiSettingsOpen(true)}>AI Settings</button>
            <button type="button" className="pj-btn is-secondary is-sm" disabled={modelState === "loading"} onClick={() => void connectToAI()}>
              {modelState === "loading" ? <Spinner size={13} /> : <RotateCcw size={13} />}Retry
            </button>
          </div>
        )}
        {active && provider && gone && (
          <div className="fa2-banner is-warning" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{provider.shortLabel} no longer offers “{active.model}”.</span>
            {replacement && replacement.id !== active.model && <button type="button" className="pj-btn is-secondary is-sm" disabled={busy} onClick={() => void pickModel(active.provider, replacement.id)}>Switch to {replacement.label}</button>}
            <button type="button" className="pj-btn is-ghost is-sm" onClick={() => setAiSettingsOpen(true)}>Choose another</button>
          </div>
        )}
        {active && provider && !gone && info?.retiring && (
          <div className="fa2-banner is-warning" role="status">
            <Info size={14} aria-hidden="true" />
            <span>{provider.shortLabel} is retiring “{modelLabel}”. Pick a newer model when you can.</span>
            <button type="button" className="pj-btn is-ghost is-sm" onClick={() => setAiSettingsOpen(true)}>Choose a model</button>
          </div>
        )}
        {notice && (
          <div className="fa2-banner" role="status">
            <Info size={14} aria-hidden="true" />
            <span>{notice}</span>
            <button type="button" className="fa2-banner-close" aria-label="Dismiss" onClick={() => setNotice("")}><X size={13} /></button>
          </div>
        )}

        {generating && activeConversationTask && (
          <div className="fa-live-task-bar" role="status" aria-live="polite">
            <div className="fa-live-task-main">
              <span className="fa-live-pulse" aria-hidden="true" />
              <div className="fa-live-task-copy">
                <div className="fa-live-task-top">
                  <span className={`fa-task-badge is-${activeConversationTask.status}`}>
                    {STATUS_BADGE_LABELS[activeConversationTask.status]}
                  </span>
                  <strong>{activeConversationTask.stage || "Working on your request…"}</strong>
                  <span className="fa-live-elapsed">
                    <Clock3 size={11} />
                    {formatElapsed(elapsedSeconds)}
                  </span>
                </div>
                {reassuranceText && <p className="fa-live-reassurance">{reassuranceText}</p>}
              </div>
              <button
                type="button"
                className="fa-stop-button is-compact"
                onClick={() => void stopGeneration()}
              >
                <Square size={11} fill="currentColor" />
                <span>Cancel task</span>
              </button>
            </div>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="fa2-home">
            <div className="fa2-hero">
              <button type="button" className="fa-hero-poke fa2-hero-mark" onClick={pokeMascot} aria-label={`Say hi to ${assistantName}`} title="Say hi">
                <AIAvatar state={assistantState} size={44} live entrance />
              </button>
              <h2><span>Hi, {displayName || "there"}</span>Can I help you with anything?</h2>
              <p>Ask about your work, or tell me what you’re planning. Nothing in your workspace changes until you say yes.</p>
            </div>
            <div className="fa2-cards">
              {STARTERS.map(({ title, hint, prompt, icon: Icon }) => (
                <button type="button" key={title} disabled={modelState === "loading" || busy} onClick={() => { if (modelState === "ready") void sendMessage(prompt); else setDraft(prompt); }}>
                  <span aria-hidden="true"><Icon size={15} /></span>
                  <strong>{title}</strong>
                  <small>{hint}</small>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div
            className="fa-messages"
            aria-live="polite"
            ref={messagesContainerRef}
            onWheel={event => {
              if (event.deltaY < 0) stickToBottomRef.current = false;
            }}
            onTouchStart={() => {
              stickToBottomRef.current = false;
            }}
            onScroll={event => {
              const container = event.currentTarget;
              const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 24;
              stickToBottomRef.current = atBottom;
              setShowScrollToLatest(!atBottom);
            }}
          >
            {messages.map(message => {
              const plan = plans[message.id];
              const task =
                (message.taskId ? tasksById[message.taskId] : undefined) ??
                (message.generationId
                  ? Object.values(tasksById).find(t => t.generationId === message.generationId)
                  : undefined);
              const taskStatus = task?.status ?? message.taskStatus;
              const isMsgRunning =
                message.role === "assistant" &&
                (taskStatus === "queued" || taskStatus === "running");
              const isMsgFailed =
                message.role === "assistant" &&
                (taskStatus === "failed" || message.generationStatus === "error");
              const isMsgCancelled =
                message.role === "assistant" &&
                (taskStatus === "cancelled" || message.generationStatus === "cancelled");
              const sent = message.role === "user" ? splitAttachmentNote(message.content) : null;

              return (
                <article className={`fa-message is-${message.role} ${message.generationStatus ? `is-${message.generationStatus}` : ""}`} key={message.id}>
                  <span className={`fa-avatar ${message.role === "assistant" ? "is-ai" : "is-user"}`}>{message.role === "assistant" ? <AIAvatar size={26} state={isMsgRunning ? (message.content.trim() ? "responding" : "thinking") : isMsgFailed ? "error" : "idle"} /> : <span>{initialsOf(userName)}</span>}</span>
                  <div className="fa-message-body">
                    <div className="fa-message-label">
                      {message.role === "assistant" ? prefs?.assistantName ?? "Folio AI" : "You"}
                      {message.role === "assistant" && taskStatus && (
                        <span className={`fa-task-badge is-${taskStatus}`}>
                          {STATUS_BADGE_LABELS[taskStatus]}
                        </span>
                      )}
                      {isMsgCancelled && !taskStatus && <em>Stopped</em>}
                    </div>

                    {message.content ? (
                      <div className={`fa-message-text${message.role === "assistant" ? " is-assistant" : ""}`}>
                        {message.role === "assistant"
                          ? <FolioAIMarkdown content={visibleText(message.content)} />
                          : sent?.text}
                        {sent && sent.names.length > 0 && (
                          <ul className="fa2-sent-files" aria-label="Attached files">
                            {sent.names.map((name, index) => <li key={`${name}-${index}`}><FileText size={12} aria-hidden="true" />{name}</li>)}
                          </ul>
                        )}
                        {(isMsgFailed || isMsgCancelled) && (
                          <span className="fa-partial-badge">
                            Partial output preserved
                          </span>
                        )}
                      </div>
                    ) : isMsgRunning ? (
                      <div className="fa-thinking">
                        <i /><i /><i />
                        <span>{task?.stage || message.stage || "Your assistant is thinking…"}</span>
                      </div>
                    ) : null}

                    {isMsgFailed && task && (
                      <div className="fa-task-error-card" role="alert">
                        <div className="fa-task-error-copy">
                          <AlertTriangle size={14} />
                          <div>
                            <strong>{task.stage || "Task interrupted before completion"}</strong>
                            <p>{task.errorMessage || "The AI task did not complete. Any partial output was saved."}</p>
                          </div>
                        </div>
                        <div className="fa-task-error-actions">
                          {task.partialContent.trim().length > 0 && (
                            <button
                              type="button"
                              className="pj-btn is-secondary is-sm"
                              disabled={generating || Boolean(runningPlan)}
                              onClick={() => void sendMessage(task.prompt, { task, keepPartial: true })}
                            >
                              <Play size={12} />
                              Resume from partial output
                            </button>
                          )}
                          <button
                            type="button"
                            className="pj-btn is-primary is-sm"
                            disabled={generating || Boolean(runningPlan)}
                            onClick={() => void sendMessage(task.prompt, { task, keepPartial: false })}
                          >
                            <RotateCcw size={12} />
                            Retry task
                          </button>
                        </div>
                      </div>
                    )}

                    {message.role === "assistant" && !isMsgRunning && !isMsgFailed && message.content && (() => {
                      const questions = questionsOf(message.content);
                      if (!questions) return null;
                      return (
                        <QuestionCard
                          questions={questions}
                          answered={messages.indexOf(message) < messages.length - 1}
                          disabled={generating || Boolean(pendingSyncTask) || Boolean(runningPlan) || modelState !== "ready"}
                          onSubmit={answer => void sendMessage(answer)}
                        />
                      );
                    })()}

                    {plan && message.role === "assistant" && (
                      <ActionPreviewCard
                        messageId={message.id}
                        actions={plan.actions}
                        status={plan.status}
                        results={plan.results}
                        names={itemNames}
                        onExecute={(id, actions) => void executePlan(id, actions)}
                        onUndo={id => void undoCalendarEvents(id)}
                        undoing={undoingPlan === message.id}
                        undoError={plan.undoError}
                      />
                    )}
                    {message.role === "assistant" && message.content && (
                      <button
                        type="button"
                        className="fa-copy"
                        aria-label={copyId === message.id ? "Copied response" : "Copy response"}
                        onClick={() => void copyMessage(message)}
                      >
                        {copyId === message.id ? <Check size={13} /> : <Copy size={13} />}
                        {copyId === message.id ? "Copied" : "Copy"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
            {showScrollToLatest && (
              <button
                type="button"
                className="fa-scroll-latest"
                onClick={() => {
                  stickToBottomRef.current = true;
                  setShowScrollToLatest(false);
                  const container = messagesContainerRef.current;
                  if (container) container.scrollTop = container.scrollHeight;
                }}
              >
                Latest message
                <ChevronDown size={14} />
              </button>
            )}
          </div>
        )}

        <div className="fa2-dock">
          {errorText && (
            <div className="fa-alert is-error" role="alert">
              <AlertTriangle size={16} />
              <span>{errorText}</span>
              {pendingSyncTask && (
                <button type="button" className="pj-btn is-secondary is-sm" onClick={() => void retryPendingSave()}>
                  Retry saving
                </button>
              )}
            </div>
          )}
          <div className="fa2-dock-row">
            {settingsButton("fa2-round is-dark fa2-wide-only")}
            <Composer
              draft={draft}
              maxLength={FOLIO_AI_CONFIG.maxInputCharacters}
              placeholder={modelState === "loading" ? "Connecting your AI…" : `Ask ${assistantName} anything…`}
              locked={busy || modelState === "loading"}
              canSend={modelState === "ready" && !busy}
              generating={generating}
              files={files}
              pdfAsText={pdfAsText}
              reading={reading}
              info={info}
              thinking={thinking}
              modelPicker={
                <ModelPicker
                  status={status}
                  label={modelLabel}
                  disabled={busy || modelState === "loading"}
                  onPick={(nextProvider, model) => void pickModel(nextProvider, model)}
                  onOpenSettings={() => setAiSettingsOpen(true)}
                />
              }
              onDraft={setDraft}
              onSend={() => void sendMessage()}
              onStop={() => void stopGeneration()}
              onAddFiles={chosen => void addFiles(chosen)}
              onRemoveFile={index => updateFiles(filesRef.current.filter((_, position) => position !== index))}
              onThinking={chooseThinking}
            />
          </div>
          <footer className="fa-chat-foot">
            <ShieldCheck size={12} />
            {local
              ? "Your key and chats stay on this computer. Messages go straight to your AI provider."
              : "Messages are processed by your own AI provider with your key. Folio history stays with your account."}
          </footer>
        </div>
        {historyButton("fa2-round fa2-wide-only fa2-history-toggle")}
      </div>

      {settingsOpen && prefs && (
        <Modal title="Assistant preferences" subtitle={isLocalMode() ? "Your preferences are saved on this computer." : "Your preferences are stored with your Folio account."} onClose={() => setSettingsOpen(false)} className="fa-settings-modal">
          <div className="fa-settings-body">
            <section className="fa-settings-section"><h3>Assistant identity</h3>
              <label className="fa-settings-field"><span>Name</span><input value={prefs.assistantName} maxLength={40} onChange={event => setPrefs({ ...prefs, assistantName: event.target.value })} /></label>
              <div className="fa-settings-field"><span>Presentation</span><div className="fa-chip-row">{ASSISTANT_PRESENTATIONS.map(value => <button key={value} type="button" className={`fa-chip ${prefs.presentation === value ? "is-on" : ""}`} onClick={() => setPrefs({ ...prefs, presentation: value as AssistantPresentation })}>{value}</button>)}</div></div>
              <div className="fa-settings-field"><span>Communication style</span><div className="fa-chip-row">{ASSISTANT_STYLES.map(value => <button key={value} type="button" className={`fa-chip ${prefs.style === value ? "is-on" : ""}`} onClick={() => setPrefs({ ...prefs, style: value as AssistantStyle })}>{value}</button>)}</div></div>
            </section>
            {prefsError && <p className="form-error" role="alert">{prefsError}</p>}
            <div className="fa-settings-actions"><button type="button" className="pj-btn is-secondary is-sm" onClick={() => { setOnboarding(true); setSettingsOpen(false); }}>Edit welcome</button><button type="button" className="pj-btn is-primary is-sm" onClick={() => void saveIdentity(prefs).then(() => setSettingsOpen(false))}><Check size={14} />Save settings</button></div>
          </div>
        </Modal>
      )}

      {aiSettingsOpen && (
        <AISettingsModal
          onClose={() => setAiSettingsOpen(false)}
          onSaved={() => {
            resetAIProvider();
            providerRef.current = null;
            setCatalog(null);
            setNotice("");
            void connectToAI();
          }}
        />
      )}

      {onboarding && prefs && (
        <Modal title="Make Folio AI feel like yours" subtitle="You can change any of this later." onClose={() => { if (prefsInitialized) setOnboarding(false); }} className="fa-onboarding-modal">
          <div className="fa-onboarding"><span className="fa-onboarding-avatar"><AIAvatar size={64} state={moodForStyle(prefs.style)} live entrance /></span>
            <p>Give your assistant a name, a presentation, and a way of speaking. Nothing here is used to guess your gender—it’s just how your assistant presents itself.</p>
            <label className="fa-settings-field"><span>Assistant name</span><input aria-label="Assistant name" autoFocus value={prefs.assistantName} maxLength={40} onChange={event => setPrefs({ ...prefs, assistantName: event.target.value })} /></label>
            <div className="fa-settings-field"><span>Presentation</span><div className="fa-chip-row">{ASSISTANT_PRESENTATIONS.map(value => <button key={value} type="button" className={`fa-chip ${prefs.presentation === value ? "is-on" : ""}`} onClick={() => setPrefs({ ...prefs, presentation: value as AssistantPresentation })}>{value}</button>)}</div></div>
            <div className="fa-settings-field"><span>Communication style</span><div className="fa-chip-row">{ASSISTANT_STYLES.map(value => <button key={value} type="button" className={`fa-chip ${prefs.style === value ? "is-on" : ""}`} onClick={() => setPrefs({ ...prefs, style: value as AssistantStyle })}>{value}</button>)}</div></div>
            {prefsError && <p className="form-error" role="alert">{prefsError}</p>}
            <div className="fa-settings-actions"><button type="button" className="pj-btn is-ghost is-sm" onClick={() => { if (prefsInitialized) setOnboarding(false); }}>Skip for now</button><button type="button" className="pj-btn is-primary is-sm" onClick={() => void saveIdentity(prefs)}><Check size={14} />Start with {prefs.assistantName || "Folio AI"}</button></div>
          </div>
        </Modal>
      )}

      {clearConfirm && (
        <Modal title="Start a new conversation?" subtitle="Your current chat is saved and stays in your history." onClose={() => setClearConfirm(false)} className="fa-clear-modal">
          <div className="fa-clear-content"><span><MessageSquare size={22} /></span><p>You can reopen or delete this chat from your history whenever you like.</p></div>
          <div className="modal-footer"><button className="pj-btn is-secondary" onClick={() => setClearConfirm(false)}>Keep chatting</button><button className="pj-btn is-primary" onClick={() => { void startNewConversation(); setClearConfirm(false); }}><Plus size={14} />New conversation</button></div>
        </Modal>
      )}
      {deleteConversationId && (
        <Modal
          title="Delete this conversation?"
          subtitle="This permanently removes the conversation and its saved messages."
          onClose={() => { if (!deletingConversation) setDeleteConversationId(null); }}
          className="fa-clear-modal"
        >
          <div className="fa-clear-content"><span className="is-danger"><Trash2 size={20} /></span><p>You can’t undo this. Other conversations and your Folio workspace won’t be affected.</p></div>
          <div className="modal-footer"><button className="pj-btn is-secondary" disabled={deletingConversation} onClick={() => setDeleteConversationId(null)}>Keep conversation</button><button className="pj-btn is-danger-ghost fa-delete-confirm" disabled={deletingConversation} onClick={() => void deleteConversation()}>{deletingConversation ? <Spinner size={14} /> : <Trash2 size={14} />}{deletingConversation ? "Deleting…" : "Delete conversation"}</button></div>
        </Modal>
      )}
    </section>
  );
}
