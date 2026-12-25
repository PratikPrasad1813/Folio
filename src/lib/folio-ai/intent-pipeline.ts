/**
 * Reading what Folio AI writes.
 *
 * A reply from the model is normal text, and it may end with one of two "blocks":
 *
 *   [AI_ACTION_PLAN]{"actions":[…]}[/AI_ACTION_PLAN]     changes Folio (shown as a plan to approve)
 *   [AI_QUESTIONS]{"questions":[…]}[/AI_QUESTIONS]       asks the person to choose (shown as buttons)
 *
 * Models are not perfect at writing JSON, so this file reads it carefully: strict JSON first, then a
 * small repair step that fixes the usual slips (comments, trailing commas, single quotes, raw line
 * breaks inside text). It never throws: a reply with nothing usable is just a normal answer, and a
 * block that is present but unusable is reported as a `problem` so the server can ask the model to
 * fix it (see reply-repair in the generate route).
 *
 * This file is shared by the browser and the server. It must not import anything that imports it back.
 */
import {
  ActionValidationError,
  AI_ACTION_PLAN_CLOSE,
  AI_ACTION_PLAN_OPEN,
  cleanRefName,
  MAX_PLAN_ACTIONS,
  PLAN_REF_REGEX,
  validateOneAction,
} from "./actions";
import { stripSearchBlocks } from "./web-search";

export const AI_QUESTIONS_OPEN = "[AI_QUESTIONS]";
export const AI_QUESTIONS_CLOSE = "[/AI_QUESTIONS]";

export type PlanAction = { id: string; params: Record<string, unknown> };

export interface AIQuestion {
  id: string;
  question: string;
  options: string[];
  /** True when the person may pick more than one answer. */
  multiple: boolean;
}

export const MAX_QUESTIONS = 4;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 8;

/** Names a model might use for an action, mapped to the real one. */
export function normalizeActionId(raw: string): string {
  const clean = raw.trim().toLowerCase().replace(/[- ]/g, "_");
  const ALIASES: Record<string, string> = {
    add_project: "create_project",
    new_project: "create_project",
    createproject: "create_project",
    create_projects: "create_project",

    add_task: "create_task",
    new_task: "create_task",
    createtask: "create_task",
    insert_task: "create_task",

    add_tasks: "create_tasks",
    new_tasks: "create_tasks",
    createtasks: "create_tasks",
    bulk_create_tasks: "create_tasks",

    edit_task: "update_task",
    updatetask: "update_task",
    modify_task: "update_task",
    edit_tasks: "update_tasks",
    bulk_update_tasks: "update_tasks",

    finish_task: "complete_task",
    completetask: "complete_task",
    mark_task_completed: "complete_task",
    mark_completed: "complete_task",
    done_task: "complete_task",

    reopentask: "reopen_task",
    uncomplete_task: "reopen_task",

    deletetask: "delete_task",
    remove_task: "delete_task",

    deletetasks: "delete_tasks",
    remove_tasks: "delete_tasks",

    add_milestone: "create_milestone",
    new_milestone: "create_milestone",
    createmilestone: "create_milestone",
    add_milestones: "create_milestones",
    new_milestones: "create_milestones",
    createmilestones: "create_milestones",
    edit_milestone: "update_milestone",
    modify_milestone: "update_milestone",
    finish_milestone: "complete_milestone",
    reach_milestone: "complete_milestone",
    remove_milestone: "delete_milestone",

    add_subtask: "create_subtasks",
    add_subtasks: "create_subtasks",
    create_subtask: "create_subtasks",
    new_subtask: "create_subtasks",
    edit_subtask: "update_subtask",
    complete_subtask: "update_subtask",
    remove_subtask: "delete_subtask",

    add_idea: "create_idea",
    createidea: "create_idea",
    capture_idea: "create_idea",
    new_idea: "create_idea",

    edit_idea: "update_idea",
    updateidea: "update_idea",

    deleteidea: "delete_idea",
    remove_idea: "delete_idea",

    convertidea: "convert_idea",
    convert_idea_to_project: "convert_idea",

    createreminder: "create_reminder",
    set_reminder: "create_reminder",
    setreminder: "create_reminder",
    add_reminder: "create_reminder",

    cancelreminder: "cancel_reminder",
    deletereminder: "delete_reminder",

    search: "search_workspace",
    searchworkspace: "search_workspace",
    workspacesummary: "workspace_summary",
    taskreport: "task_report",
    projectreport: "project_report",
  };
  return ALIASES[clean] || clean;
}

/* ------------------------------------------------------------------ */
/* Reading JSON the way a model writes it                              */
/* ------------------------------------------------------------------ */

/**
 * Fixes the usual slips in model-written JSON without touching text inside strings:
 * comments, trailing commas, single-quoted or curly-quoted strings, unquoted keys,
 * Python-style True/False/None, and raw line breaks inside a string.
 */
export function repairJson(raw: string): string {
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/\[\/?(?:AI_ACTION_PLAN|AI_QUESTIONS)\]/gi, "");
  let out = "";
  let i = 0;
  const n = text.length;
  const isSpace = (c: string) => c === " " || c === "\n" || c === "\r" || c === "\t";
  const lastSignificant = () => {
    for (let k = out.length - 1; k >= 0; k--) if (!isSpace(out[k])) return out[k];
    return "";
  };
  const readString = (quote: string, closers: string[]) => {
    // i is just after the opening quote. Always writes a double-quoted JSON string.
    let value = "";
    while (i < n) {
      const c = text[i];
      if (c === "\\") {
        const next = text[i + 1] ?? "";
        if (next === "'") value += "'";
        else value += c + next;
        i += 2;
        continue;
      }
      if (closers.includes(c)) { i++; break; }
      if (c === "\n") value += "\\n";
      else if (c === "\r") { /* dropped */ }
      else if (c === "\t") value += "\\t";
      else if (c === '"' && quote !== '"') value += '\\"';
      else value += c;
      i++;
    }
    return `"${value}"`;
  };
  while (i < n) {
    const c = text[i];
    if (c === '"') { i++; out += readString('"', ['"']); continue; }
    if (c === "'") { i++; out += readString("'", ["'"]); continue; }
    if (c === "“" || c === "”") { i++; out += readString("“", ["”", "“"]); continue; }
    if (c === "/" && text[i + 1] === "/") { while (i < n && text[i] !== "\n") i++; continue; }
    if (c === "/" && text[i + 1] === "*") { i += 2; while (i < n && !(text[i] === "*" && text[i + 1] === "/")) i++; i += 2; continue; }
    if (c === ",") {
      let k = i + 1;
      while (k < n && isSpace(text[k])) k++;
      if (text[k] === "}" || text[k] === "]") { i++; continue; }
    }
    if (/[A-Za-z_]/.test(c)) {
      let k = i;
      while (k < n && /[A-Za-z0-9_$-]/.test(text[k])) k++;
      const word = text.slice(i, k);
      let after = k;
      while (after < n && isSpace(text[after])) after++;
      const prev = lastSignificant();
      if (text[after] === ":" && (prev === "{" || prev === ",")) out += `"${word}"`;
      else if (word === "True") out += "true";
      else if (word === "False") out += "false";
      else if (word === "None") out += "null";
      else out += word;
      i = k;
      continue;
    }
    out += c;
    i++;
  }
  return out.trim();
}

/** JSON.parse, falling back to repairJson. Throws when neither works. */
export function parseModelJson(raw: string): unknown {
  const text = raw.trim();
  try {
    return JSON.parse(text);
  } catch {
    return JSON.parse(repairJson(text));
  }
}

/** The end of the JSON value that starts at `start` ("{" or "["), or -1 when it is never closed. Strings are respected. */
function balancedEnd(text: string, start: number): number {
  const open = text[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString: string | null = null;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") { i++; continue; }
      if (c === inString) inString = null;
      continue;
    }
    if (c === '"') { inString = c; continue; }
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

interface Block { start: number; end: number; raw: string; tagged: boolean }

/** Finds the text of a block between its tags; an unclosed block runs to the end of the reply. */
function findTagged(content: string, open: string, close: string): Block | null {
  const start = content.indexOf(open);
  if (start < 0) return null;
  const closeAt = content.lastIndexOf(close);
  const end = closeAt > start ? closeAt + close.length : content.length;
  const raw = content.slice(start + open.length, closeAt > start ? closeAt : content.length);
  return { start, end, raw, tagged: true };
}

/** Candidate plan JSON: tagged block first, then a ```json fence, then a bare {"actions": …} object, then a bare array. */
function planCandidates(content: string): Block[] {
  const found: Block[] = [];
  const tagged = findTagged(content, AI_ACTION_PLAN_OPEN, AI_ACTION_PLAN_CLOSE);
  if (tagged) found.push(tagged);
  const fence = /```(?:json)?\s*([\s\S]*?)```/gi;
  for (let m = fence.exec(content); m; m = fence.exec(content)) {
    if (/"actions"|'actions'|\bactions\s*:/.test(m[1])) found.push({ start: m.index, end: m.index + m[0].length, raw: m[1], tagged: false });
  }
  const bare = /\{\s*["']?actions["']?\s*:/.exec(content);
  if (bare) {
    const end = balancedEnd(content, bare.index);
    found.push({ start: bare.index, end: end < 0 ? content.length : end, raw: content.slice(bare.index, end < 0 ? content.length : end), tagged: false });
  }
  const array = /\[\s*\{\s*["']?id["']?\s*:\s*["'][a-z_]+["']/i.exec(content);
  if (array && !tagged) {
    const end = balancedEnd(content, array.index);
    if (end > 0) found.push({ start: array.index, end, raw: content.slice(array.index, end), tagged: false });
  }
  return found;
}

function actionList(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.actions)) return record.actions;
    if (record.plan && typeof record.plan === "object" && Array.isArray((record.plan as Record<string, unknown>).actions)) return (record.plan as Record<string, unknown>).actions as unknown[];
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* A plan, one step at a time                                          */
/* ------------------------------------------------------------------ */

/**
 * One step of a plan as the model wrote it, and what became of it. A plan is read step by step so that one
 * slip (a bad date, an id with extra words) costs only that step, not the whole plan.
 */
export interface PlanStep {
  /** Where the step stands in the plan as written (0 is the first). */
  position: number;
  /** The step as the model wrote it. Kept so a step that was fine can be sent again exactly as it was. */
  raw: unknown;
  /** The checked step, or null when it cannot be used. */
  action: PlanAction | null;
  /** Why the step cannot be used, in plain English, written for the model. Null when it can. */
  reason: string | null;
}

export interface PlanReading {
  steps: PlanStep[];
  /** True when the plan stopped before it was finished (cut off, or longer than one plan can hold). */
  cutOff: boolean;
}

export interface ReadOptions {
  /** Every id the model has been shown, lower case. When given, an id that is not in it is treated as made up. */
  knownIds?: ReadonlySet<string>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** Words in a step that are about the step itself, not about what it does. */
const STEP_NOTES = new Set(["id", "action", "type", "tool", "reason", "rationale", "comment", "explanation", "why", "step", "index"]);

/** due_date → dueDate, project_id → projectId. Keys that are already fine are left alone. */
function camelKeys(value: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const camel = /^[a-z]+(?:_[a-z0-9]+)+$/.test(key) ? key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase()) : key;
    out[camel in value && camel !== key ? key : camel] = item;
  }
  return out;
}

/** The parameters of a step, wherever the model put them: params, parameters, arguments, or written straight into the step. */
function stepParams(item: Record<string, unknown>): Record<string, unknown> {
  for (const key of ["params", "parameters", "arguments", "args", "input"]) {
    const value = item[key];
    if (isRecord(value)) return { ...value };
    if (typeof value === "string") {
      try {
        const parsed = parseModelJson(value);
        if (isRecord(parsed)) return { ...parsed };
      } catch {
        // not JSON: the step is checked without it and reports what is missing
      }
    }
  }
  return Object.fromEntries(Object.entries(item).filter(([key]) => !STEP_NOTES.has(key)));
}

/** A step written in one of the shapes models use, as `{ id, params }` with Folio's own names. */
function normalizeStep(item: unknown): unknown {
  if (!isRecord(item)) return item;
  const rawId = [item.id, item.action, item.type, item.tool].find((value): value is string => typeof value === "string");
  if (rawId === undefined) return item;
  const id = normalizeActionId(rawId);
  const params = camelKeys(stepParams(item));
  for (const list of ["tasks", "milestones"]) {
    const entries = params[list];
    if (Array.isArray(entries)) params[list] = entries.map(entry => (isRecord(entry) ? camelKeys(entry) : entry));
  }
  if ((id === "create_project" || id === "update_project") && params.name === undefined) {
    const alias = params.title ?? params.projectName;
    if (typeof alias === "string") params.name = alias;
  }
  if ((id === "create_task" || id === "create_milestone" || id === "create_idea") && params.title === undefined && typeof params.name === "string") params.title = params.name;
  return { id, params };
}

const ID_PARAMS = /^(?:project|milestone|task|idea|subtask)Ids?$/;

/** Walks a step's parameters (and the items in its lists), calling `visit` for every value under an id key. */
function eachIdValue(value: unknown, visit: (key: string, id: string) => void, depth = 0) {
  if (depth > 4 || !value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const entry of value) eachIdValue(entry, visit, depth + 1);
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (ID_PARAMS.test(key)) {
      for (const id of Array.isArray(entry) ? entry : [entry]) if (typeof id === "string") visit(key, id);
    } else if (entry && typeof entry === "object") {
      eachIdValue(entry, visit, depth + 1);
    }
  }
}

/** Every "ref" name a step gives to something it creates, including those on the items in its lists. */
function eachRefDefined(value: unknown, visit: (name: string) => void, depth = 0) {
  if (depth > 4 || !value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const entry of value) eachRefDefined(entry, visit, depth + 1);
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (key === "ref" && (typeof entry === "string" || typeof entry === "number")) {
      const name = cleanRefName(String(entry)).toLowerCase();
      if (name) visit(name);
    } else if (entry && typeof entry === "object") {
      eachRefDefined(entry, visit, depth + 1);
    }
  }
}

type MadeKind = "project" | "milestone" | "task" | "idea" | "subtask";
/** What each action creates, so a later step that asks for “the last task” can be tied to the step that makes it. */
const CREATES: Record<string, MadeKind> = {
  create_project: "project", convert_idea: "project",
  create_milestone: "milestone", create_milestones: "milestone",
  create_task: "task", create_tasks: "task",
  create_idea: "idea", create_subtasks: "subtask",
};
const KIND_REF = /^(?:last_|create_|new_)?(project|milestone|task|idea|subtask)s?$/;

function checkOne(raw: unknown, position: number, options: ReadOptions): PlanStep {
  if (typeof raw === "string") return { position, raw, action: null, reason: `Action ${position + 1}: this step is not valid JSON (look for a stray quote or bracket).` };
  try {
    const action = validateOneAction(normalizeStep(raw), position);
    if (options.knownIds) {
      const madeUp: { key: string; id: string }[] = [];
      eachIdValue(action.params, (key, id) => {
        if (!PLAN_REF_REGEX.test(id) && !options.knownIds?.has(id.toLowerCase())) madeUp.push({ key, id });
      });
      if (madeUp.length) {
        const { key, id } = madeUp[0];
        return { position, raw, action: null, reason: `Action ${position + 1} (${action.id}): “${key}” (${id.slice(0, 8)}…) is not in the workspace snapshot. Copy an id exactly as it is listed there, or use a $ref to something this plan creates.` };
      }
    }
    return { position, raw, action, reason: null };
  } catch (error) {
    if (error instanceof ActionValidationError) return { position, raw, action: null, reason: error.message };
    return { position, raw, action: null, reason: `Action ${position + 1}: this step could not be checked.` };
  }
}

/**
 * A step that points at something an earlier step was meant to create cannot stand when that step could not be
 * used. Such steps are set aside too, with the reason, so they can be sent again together with the step they need.
 */
function setAsideOrphans(steps: PlanStep[]) {
  const okRefs = new Set<string>();
  const failedRefs = new Set<string>();
  const okKinds = new Set<MadeKind>();
  const failedKinds = new Set<MadeKind>();
  let setAside = 0;
  for (const step of steps) {
    if (step.action) {
      const needs: string[] = [];
      eachIdValue(step.action.params, (_key, id) => {
        if (!PLAN_REF_REGEX.test(id)) return;
        const name = id.replace(/^\$/, "").replace(/\.id$/i, "").toLowerCase();
        if (/^\d+$/.test(name) || name === "prev" || name === "previous") {
          // Steps are counted by position, and the count changes when an earlier step is left out.
          if (setAside > 0) needs.push(`it points at an earlier step by number (“$${name}”), and the numbering changed when a step could not be used. Use a “ref” name instead`);
          return;
        }
        if (okRefs.has(name)) return;
        const kind = KIND_REF.exec(name)?.[1] as MadeKind | undefined;
        const wantedKind = name === "convert_idea" ? "project" : kind;
        if (wantedKind) {
          if (!okKinds.has(wantedKind) && failedKinds.has(wantedKind)) needs.push(`it needs “$${name}”, and the step that creates a ${wantedKind} could not be used`);
          return;
        }
        if (failedRefs.has(name)) needs.push(`it needs “$${name}”, and the step that creates it could not be used`);
      });
      if (needs.length) {
        step.reason = `Action ${step.position + 1} (${step.action.id}): ${needs[0]}.`;
        step.action = null;
      }
    }
    if (step.action) {
      eachRefDefined(step.action.params, name => okRefs.add(name));
      const made = CREATES[step.action.id];
      if (made) okKinds.add(made);
    } else {
      setAside++;
      eachRefDefined(step.raw, name => failedRefs.add(name));
      const rawId = isRecord(step.raw) ? [step.raw.id, step.raw.action, step.raw.type, step.raw.tool].find((value): value is string => typeof value === "string") : undefined;
      const made = rawId ? CREATES[normalizeActionId(rawId)] : undefined;
      if (made) failedKinds.add(made);
    }
  }
}

/** Reads the steps of a plan: each is checked on its own, then those that depend on a failed step are set aside. */
export function readPlanSteps(items: unknown[], cutOff: boolean, options: ReadOptions = {}): PlanReading {
  const steps = items.slice(0, MAX_PLAN_ACTIONS).map((raw, index) => checkOne(raw, index, options));
  setAsideOrphans(steps);
  return { steps, cutOff: cutOff || items.length > MAX_PLAN_ACTIONS };
}

/**
 * The steps that were written before a plan was cut off. Goes through the text one whole `{…}` at a time, so
 * every step that is complete is kept and only the unfinished one at the end is lost.
 */
function salvageItems(text: string): { items: unknown[]; cutOff: boolean } {
  const key = /["']?actions["']?\s*:\s*\[/.exec(text);
  let at = key ? key.index + key[0].length : text.trimStart().startsWith("[") ? text.indexOf("[") + 1 : -1;
  if (at < 0) return { items: [], cutOff: true };
  const items: unknown[] = [];
  let closed = false;
  while (at < text.length) {
    const c = text[at];
    if (c === "]") { closed = true; break; }
    if (c !== "{") { at++; continue; }
    const end = balancedEnd(text, at);
    if (end < 0) break;
    const piece = text.slice(at, end);
    try {
      items.push(parseModelJson(piece));
    } catch {
      items.push(piece);
    }
    at = end;
  }
  return { items, cutOff: !closed };
}

const NOT_VALID_JSON = "The action plan is not valid JSON. It may have been cut off before the end; if so, write a shorter plan (fewer words in descriptions, and use create_tasks / create_milestones to group steps).";

/** The steps inside one plan block, however much of it can be read. */
function rawPlanFrom(raw: string): { items: unknown[]; cutOff: boolean } | { problem: string } {
  try {
    const list = actionList(parseModelJson(raw));
    if (!list || list.length === 0) return { problem: "The action plan has no \"actions\" list." };
    return { items: list, cutOff: false };
  } catch {
    const salvaged = salvageItems(raw);
    return salvaged.items.length ? salvaged : { problem: NOT_VALID_JSON };
  }
}

function readPlanBlock(raw: string, options: ReadOptions): { reading: PlanReading } | { problem: string } {
  const read = rawPlanFrom(raw);
  return "problem" in read ? read : { reading: readPlanSteps(read.items, read.cutOff, options) };
}

/** The first thing wrong with a reading, as one sentence for the model. */
function describeReading(reading: PlanReading): string {
  return reading.steps.find(step => step.reason)?.reason ?? NOT_VALID_JSON;
}

/* ------------------------------------------------------------------ */
/* Questions with choices                                              */
/* ------------------------------------------------------------------ */

function readQuestionBlock(raw: string): { questions: AIQuestion[] } | { problem: string } {
  let parsed: unknown;
  try {
    parsed = parseModelJson(raw);
  } catch {
    return { problem: "The questions block is not valid JSON." };
  }
  const list = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).questions : null;
  if (!Array.isArray(list) || list.length === 0) return { problem: "The questions block has no \"questions\" list." };
  if (list.length > MAX_QUESTIONS) return { problem: `Ask at most ${MAX_QUESTIONS} questions at a time.` };
  const questions: AIQuestion[] = [];
  for (let index = 0; index < list.length; index++) {
    const entry = list[index];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return { problem: `Question ${index + 1} is not an object.` };
    const record = entry as Record<string, unknown>;
    const question = typeof record.question === "string" ? record.question.replace(/\s+/g, " ").trim() : "";
    if (question.length < 3) return { problem: `Question ${index + 1} has no question text.` };
    const rawOptions = Array.isArray(record.options) ? record.options : [];
    const options = [...new Set(rawOptions
      .map(option => (typeof option === "string" ? option : option && typeof option === "object" && typeof (option as Record<string, unknown>).label === "string" ? (option as Record<string, string>).label : ""))
      .map(option => option.replace(/\s+/g, " ").trim().slice(0, 120))
      .filter(Boolean))];
    if (options.length < MIN_OPTIONS) return { problem: `Question ${index + 1} needs at least ${MIN_OPTIONS} different answer options.` };
    questions.push({
      id: typeof record.id === "string" && /^[A-Za-z0-9_-]{1,30}$/.test(record.id) ? record.id : `q${index + 1}`,
      question: question.slice(0, 300),
      options: options.slice(0, MAX_OPTIONS),
      multiple: record.multiple === true,
    });
  }
  return { questions };
}

/* ------------------------------------------------------------------ */
/* One reading of a whole reply                                        */
/* ------------------------------------------------------------------ */

export interface ReplyAnalysis {
  /** The validated plan, or null. Never set when questions are asked: answers come first. */
  plan: PlanAction[] | null;
  questions: AIQuestion[] | null;
  /** Set when a plan or questions block is in the reply but cannot be used. Plain English, written for the model. */
  problem: string | null;
  /**
   * Only present when a plan was written but cannot be used whole: every step it held, each with what is wrong
   * with it, so the good steps can be kept and only the bad ones sent back. Absent otherwise.
   */
  reading?: PlanReading;
}

export function analyseReply(content: string, options: ReadOptions = {}): ReplyAnalysis {
  const empty: ReplyAnalysis = { plan: null, questions: null, problem: null };
  if (!content || typeof content !== "string") return empty;
  try {
    const questionBlock = findTagged(content, AI_QUESTIONS_OPEN, AI_QUESTIONS_CLOSE);
    if (questionBlock) {
      const read = readQuestionBlock(questionBlock.raw);
      return "questions" in read ? { plan: null, questions: read.questions, problem: null } : { ...empty, problem: read.problem };
    }
    const candidates = planCandidates(content);
    let problem: string | null = null;
    let reading: PlanReading | undefined;
    for (const candidate of candidates) {
      const read = readPlanBlock(candidate.raw, options);
      if ("reading" in read) {
        const steps = read.reading.steps;
        // A plan only counts as a plan when every step is usable and it was written to its end.
        if (!read.reading.cutOff && steps.every(step => step.action)) return { plan: steps.map(step => step.action as PlanAction), questions: null, problem: null };
        reading ??= read.reading;
        problem ??= describeReading(read.reading);
      } else {
        problem ??= read.problem;
      }
    }
    // A bare fence or object only counts as an attempt at a plan when it really looked like one.
    return { ...empty, problem: candidates.length ? problem : null, ...(reading ? { reading } : {}) };
  } catch {
    // Reading a reply must never be what stops a chat: nothing usable is a normal answer.
    return empty;
  }
}

/** The ids the model has been shown, lower case, from the text of a conversation. */
export function idsInText(texts: readonly string[]): Set<string> {
  const found = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi)) found.add(match[0].toLowerCase());
  }
  return found;
}

/** Extract an action plan from an assistant reply, if a valid one is present. */
export function extractActionPlan(content: string): PlanAction[] | null {
  return analyseReply(content).plan;
}

/** Same as extractActionPlan (kept under its older name). */
export function repairAndExtractActionPlan(content: string): PlanAction[] | null {
  return extractActionPlan(content);
}

export function extractQuestions(content: string): AIQuestion[] | null {
  return analyseReply(content).questions;
}

/** The reply as the person should read it: without the plan or questions blocks. */
export function stripProtocolBlocks(content: string): string {
  // A web search the model asked for is Folio's business, not the person's: it is never shown.
  let text = stripSearchBlocks(content);
  const questionBlock = findTagged(text, AI_QUESTIONS_OPEN, AI_QUESTIONS_CLOSE);
  if (questionBlock) text = `${text.slice(0, questionBlock.start)}${text.slice(questionBlock.end)}`;
  const planTagged = findTagged(text, AI_ACTION_PLAN_OPEN, AI_ACTION_PLAN_CLOSE);
  if (planTagged) text = `${text.slice(0, planTagged.start)}${text.slice(planTagged.end)}`;
  // A stray closing tag from a block whose opening tag was lost.
  for (const tag of [AI_ACTION_PLAN_CLOSE, AI_QUESTIONS_CLOSE]) {
    const at = text.indexOf(tag);
    if (at >= 0) text = text.slice(0, at);
  }
  // A plan the model wrote without the tags: remove it too, so it never shows as raw JSON.
  const ranges = planCandidates(text)
    .filter(candidate => !candidate.tagged)
    .map(candidate => [candidate.start, candidate.end] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  for (const [from, to] of merged.reverse()) text = `${text.slice(0, from)}${text.slice(to)}`;
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

/* ------------------------------------------------------------------ */
/* Asking the model to fix its own block                               */
/* ------------------------------------------------------------------ */

/** The follow-up message that asks the model to resend only the block that could not be used. */
export function repairRequest(problem: string): string {
  return [
    "[Folio] Your last reply could not be used as written.",
    `Problem: ${problem}`,
    "Send only the corrected block now: the same kind of block as before, complete and valid JSON, wrapped in its tags",
    `(${AI_ACTION_PLAN_OPEN}…${AI_ACTION_PLAN_CLOSE} or ${AI_QUESTIONS_OPEN}…${AI_QUESTIONS_CLOSE}). Do not repeat the explanation and do not apologise.`,
    "Use only ids from the workspace snapshot, or $refs to things created earlier in the same plan. Keep the text short so the block is not cut off.",
  ].join("\n");
}

/** The tagged block (tags included) from a repair reply, or null. */
export function blockFromRepair(reply: string): string | null {
  for (const [open, close] of [[AI_QUESTIONS_OPEN, AI_QUESTIONS_CLOSE], [AI_ACTION_PLAN_OPEN, AI_ACTION_PLAN_CLOSE]] as const) {
    const block = findTagged(reply, open, close);
    if (block && block.raw.trim()) return `${open}\n${block.raw.trim()}\n${close}`;
  }
  const candidate = planCandidates(reply)[0];
  return candidate ? `${AI_ACTION_PLAN_OPEN}\n${candidate.raw.trim()}\n${AI_ACTION_PLAN_CLOSE}` : null;
}

/** The first reply with its unusable block swapped for the repaired one. */
export function spliceRepair(original: string, block: string): string {
  const lead = stripProtocolBlocks(original);
  return `${lead}${lead ? "\n\n" : ""}${block}`;
}

/* ------------------------------------------------------------------ */
/* Fixing only the steps that need it                                  */
/* ------------------------------------------------------------------ */

/** The plan block for these steps, written as the model wrote them. */
export function planBlockFrom(items: readonly unknown[]): string {
  return `${AI_ACTION_PLAN_OPEN}\n${JSON.stringify({ actions: items })}\n${AI_ACTION_PLAN_CLOSE}`;
}

/** What a step in a reading is called in a message to the model: “step 3”. */
const stepName = (step: PlanStep) => `step ${step.position + 1}`;

/** A step as the model wrote it, cut short enough to show back to it. */
function shownBack(raw: unknown): string {
  const text = typeof raw === "string" ? raw : JSON.stringify(raw) ?? "";
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

/** The reason without the “Action 3 (create_task): ” front, since the message names the step already. */
const reasonOnly = (reason: string | null) => (reason ?? "it could not be used").replace(/^Action \d+(?: \([a-z_]+\))?: /, "");

const MAX_STEPS_SHOWN = 12;

/**
 * The follow-up message for a plan that is mostly fine: names only the steps that could not be used (and what
 * is wrong with each) and, if the plan stopped early, asks for the rest. `moreToCome` says the plan is unfinished;
 * it is passed in because a plan put back together after a first fix no longer shows that it was cut off.
 */
export function repairStepsRequest(reading: PlanReading, moreToCome: boolean = reading.cutOff): string {
  const failing = reading.steps.filter(step => !step.action);
  const lines = ["[Folio] Your plan was almost right, and nothing has been changed yet."];
  if (failing.length) {
    lines.push(failing.length === 1 ? "One step could not be used:" : `${failing.length} steps could not be used:`);
    for (const step of failing.slice(0, MAX_STEPS_SHOWN)) {
      lines.push(`- ${stepName(step)}: ${reasonOnly(step.reason)}`);
      lines.push(`  You wrote: ${shownBack(step.raw)}`);
    }
    if (failing.length > MAX_STEPS_SHOWN) lines.push(`- …and ${failing.length - MAX_STEPS_SHOWN} more steps with the same kind of problem.`);
    lines.push("Send only those steps again, corrected and in the same order. Do not repeat the steps that were fine.");
    lines.push("Keep the same \"ref\" names so the later steps still point at them, and copy ids character for character from the workspace snapshot.");
  }
  if (moreToCome) {
    const last = [...reading.steps].reverse().find(step => step.action);
    lines.push(
      failing.length
        ? `The plan also stopped early${last ? ` (the last step I could read was ${stepName(last)})` : ""}. After the corrected steps, add the steps that were still missing, as short as you can.`
        : `The plan stopped early${last ? `: the last step I could read was ${stepName(last)}` : ""}. Send only the steps that were still missing, as short as you can, and do not repeat the steps already written.`,
    );
  }
  lines.push(`Put them in one block: ${AI_ACTION_PLAN_OPEN}{"actions":[…]}${AI_ACTION_PLAN_CLOSE}. Complete, valid JSON on a single line, no explanation and no apology.`);
  return lines.join("\n");
}

/** A short name for a step, to tell whether two steps are the same one written twice. */
function stepKey(raw: unknown): string {
  if (!isRecord(raw)) return "";
  const rawId = [raw.id, raw.action, raw.type, raw.tool].find((value): value is string => typeof value === "string") ?? "";
  const params = stepParams(raw);
  const first = (value: unknown) => (Array.isArray(value) && isRecord(value[0]) ? String(value[0].title ?? value[0].name ?? "") : "");
  const label = params.ref ?? params.title ?? params.name ?? params.taskId ?? params.projectId ?? params.milestoneId ?? params.ideaId ?? first(params.tasks) ?? first(params.milestones) ?? "";
  return `${normalizeActionId(rawId)}|${String(label)}`;
}

/**
 * Puts the model's second attempt into the plan. The steps that were fine stay exactly as they were; the new
 * versions take the places of the steps that could not be used (in order); anything extra is the rest of a plan
 * that stopped early. Returns the whole list of steps, or null when the reply held no steps.
 */
export function mergeRepairedSteps(reading: PlanReading, fixedReply: string): { items: unknown[]; cutOff: boolean } | null {
  let returned: { items: unknown[]; cutOff: boolean } | null = null;
  for (const candidate of planCandidates(fixedReply)) {
    const read = rawPlanFrom(candidate.raw);
    if ("items" in read && read.items.length) { returned = read; break; }
  }
  if (!returned) return null;
  const failing = reading.steps.filter(step => !step.action);
  // The model sent the whole plan again instead of only the steps to fix: take it as it is.
  if (returned.items.length > failing.length && reading.steps.length && stepKey(returned.items[0]) === stepKey(reading.steps[0].raw)) return returned;
  const queue = [...returned.items];
  const take = (step: PlanStep): unknown => {
    if (queue.length === 0) return step.raw;
    // The same number of steps back as steps to fix: they are the fixes, in order. Otherwise match by what the step is.
    if (returned.items.length === failing.length) return queue.shift();
    const key = stepKey(step.raw);
    const at = key ? queue.findIndex(entry => stepKey(entry) === key) : -1;
    return at >= 0 ? queue.splice(at, 1)[0] : step.raw;
  };
  const items = reading.steps.map(step => (step.action ? step.raw : take(step)));
  const written = new Set(items.map(item => JSON.stringify(item)));
  for (const extra of queue) if (!written.has(JSON.stringify(extra))) items.push(extra);
  return { items, cutOff: returned.cutOff };
}
