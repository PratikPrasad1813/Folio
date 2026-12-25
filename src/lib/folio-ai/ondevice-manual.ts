/**
 * The instructions for Folio AI and Folio AI Lite, the models that run on the person's computer.
 *
 * A model that small cannot hold the full operating manual (see operating-manual.ts) and still have room for the
 * workspace and the chat, and it follows a short, concrete rulebook much better than a long one. So these models get
 * a compact manual built for each message: the few rules that matter, only the actions the request is likely to
 * need, and one or two worked examples of that kind of request. Nothing here is "training": the model is the
 * original, and this is the page of instructions it reads before every message.
 *
 * Which request is which is decided here, in code, by simple word rules, not by the model. The examples are real
 * plans: the tests run every one of them through the same checker that vets the model's own plans.
 */
import { AI_ACTION_PLAN_CLOSE, AI_ACTION_PLAN_OPEN } from "@/lib/folio-ai/actions";
import { describeActions } from "@/lib/folio-ai/operating-manual";
import { AI_QUESTIONS_CLOSE, AI_QUESTIONS_OPEN } from "@/lib/folio-ai/intent-pipeline";
import { shiftDay } from "@/lib/folio-ai/workspace-context";
import { SEARCH_RULES_SHORT } from "@/lib/folio-ai/web-search";
import type { AIPreferences, CalendarAccess } from "@/lib/folio-ai/types";
import { calendarActionAllowed, calendarRulesShort } from "@/lib/folio-ai/calendar-access";
import type { OnDeviceProviderId } from "@/lib/folio-ai/provider-catalog";

export type Topic = "task" | "plan" | "update" | "delete" | "calendar" | "reminder" | "ideas" | "report" | "chat";

/** What each model is given to work with. The context size is set in src-tauri/engine-manifest.json. */
export const ONDEVICE_LIMITS: Record<OnDeviceProviderId, { contextTokens: number; outputTokens: number; snapshotChars: number; historyChars: number; actions: number; examples: number }> = {
  "folio-ai": { contextTokens: 8192, outputTokens: 2048, snapshotChars: 7_000, historyChars: 6_000, actions: 14, examples: 2 },
  "folio-ai-lite": { contextTokens: 4096, outputTokens: 1200, snapshotChars: 3_200, historyChars: 2_400, actions: 8, examples: 1 },
};

/** How much of the chat and of the workspace a request carries. A file takes most of the room, so these shrink. */
export function ondeviceBudget(model: OnDeviceProviderId, withFiles: boolean): { snapshotChars: number; historyChars: number } {
  const limits = ONDEVICE_LIMITS[model];
  if (!withFiles) return { snapshotChars: limits.snapshotChars, historyChars: limits.historyChars };
  return model === "folio-ai" ? { snapshotChars: 2_500, historyChars: 1_500 } : { snapshotChars: 1_400, historyChars: 800 };
}

/* ------------------------------------------------------------------ */
/* Which kind of request is this?                                       */
/* ------------------------------------------------------------------ */

const RULES: { topic: Topic; pattern: RegExp }[] = [
  { topic: "calendar", pattern: /\b(calendar|appointment|meeting|time[- ]?block|block (?:out )?(?:an? |two |one |some )?(?:hour|time)|schedule (?:a|an|my|the|me)|plan (?:out )?my (?:day|week|today|tomorrow))\b|\bplan (?:today|tomorrow)\b/i },
  { topic: "reminder", pattern: /\bremind(?:er|ers| me)?\b/i },
  { topic: "ideas", pattern: /\bideas?\b|\bbrainstorm/i },
  { topic: "delete", pattern: /\b(delete|remove|erase|get rid of|archive|cancel)\b/i },
  { topic: "update", pattern: /\b(mark|complete|finish(?:ed)?|done|reopen|rename|change|move|reschedule|postpone|push back|bring forward|update|edit|set (?:the )?(?:priority|due|status))\b/i },
  { topic: "report", pattern: /\b(summar(?:y|ise|ize)|report|overview|status|how (?:am|are) (?:i|we) doing|what(?:'s| is| are)? (?:due|overdue|left|next|on)|what do i have|what should i)\b/i },
  { topic: "plan", pattern: /\b(plan|project|roadmap|break (?:it |this )?down|milestones?|launch|prepare for|study plan|steps to|help me (?:start|organi[sz]e|get ready)|goal)\b/i },
  { topic: "task", pattern: /\b(add|create|new|make|put|todo|to-do|task|need to|have to|don't forget)\b/i },
];

/** The kinds of request a message is, most specific first. A message that matches nothing is just a chat. */
export function classifyRequest(text: string): Topic[] {
  const found: Topic[] = [];
  for (const rule of RULES) if (rule.pattern.test(text) && !found.includes(rule.topic)) found.push(rule.topic);
  return found.length ? found : ["chat"];
}

/** The actions each kind of request may need, most useful first. */
export const ACTIONS_FOR: Record<Topic, string[]> = {
  task: ["create_task", "create_tasks", "update_task", "complete_task"],
  plan: ["create_project", "create_milestones", "create_tasks", "update_project"],
  update: ["update_task", "complete_task", "reopen_task", "update_tasks", "update_project", "update_milestone", "complete_milestone"],
  delete: ["delete_task", "delete_tasks", "delete_project", "archive_project", "delete_idea", "delete_milestone"],
  calendar: ["create_calendar_event", "list_calendar_events", "update_calendar_event", "delete_calendar_event", "update_task"],
  reminder: ["create_reminder", "list_reminders", "cancel_reminder", "update_task"],
  ideas: ["create_idea", "update_idea", "convert_idea", "delete_idea"],
  report: ["workspace_summary", "task_report", "project_report", "search_workspace"],
  chat: ["create_task", "search_workspace"],
};

/** The actions to describe for a request: those of its kinds, in order, up to `limit`. */
export function actionsFor(topics: Topic[], limit: number, calendar: CalendarAccess): string[] {
  const chosen: string[] = [];
  for (const topic of topics) {
    for (const id of ACTIONS_FOR[topic]) {
      if (!calendarActionAllowed(id, calendar)) continue;
      if (!chosen.includes(id)) chosen.push(id);
    }
  }
  // Searching is always allowed: it is how an item that is not in the snapshot is found.
  if (!chosen.includes("search_workspace") && chosen.length < limit) chosen.push("search_workspace");
  return chosen.slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* Worked examples                                                      */
/* ------------------------------------------------------------------ */

/** Stands where a real id from the snapshot goes. It is not an id, so a model that copies it is caught by the id check. */
export const ID_PLACEHOLDER = "<id from the snapshot>";

interface Example {
  topic: Topic;
  person: string;
  /** What the assistant says before the plan (or the whole reply, when there is no plan). */
  reply: string;
  actions?: { id: string; params: Record<string, unknown> }[];
  rationale?: string;
}

/** The worked examples, with every date counted from `today`. */
export function examples(today: string): Example[] {
  const day = (offset: number) => shiftDay(today, offset);
  return [
    {
      topic: "task",
      person: "Remind me to call the dentist tomorrow",
      reply: "Done. I'll add that for tomorrow, with a reminder.",
      actions: [{ id: "create_task", params: { title: "Call the dentist", dueDate: day(1), priority: "Medium", reminderEnabled: true } }],
      rationale: "One small task with a reminder.",
    },
    {
      topic: "plan",
      person: "Help me launch my portfolio website in three weeks",
      reply: "Three weeks is enough if the design is settled first. I'll set up one project with a checkpoint each week.",
      actions: [
        { id: "create_project", params: { ref: "site", name: "Portfolio website", description: "Design, build and launch my portfolio.", priority: "High", dueDate: day(21) } },
        { id: "create_milestones", params: { projectId: "$site", milestones: [{ ref: "design", title: "Design settled", dueDate: day(7) }, { ref: "build", title: "Site built", dueDate: day(14) }, { ref: "live", title: "Launched", dueDate: day(21) }] } },
        { id: "create_tasks", params: { projectId: "$site", tasks: [
          { title: "Pick the best work to show", milestoneId: "$design", priority: "High", dueDate: day(3), estimateMinutes: 60 },
          { title: "Sketch the page layout", milestoneId: "$design", priority: "High", dueDate: day(6), estimateMinutes: 90 },
          { title: "Build the pages", milestoneId: "$build", priority: "Medium", dueDate: day(13), estimateMinutes: 240, subtasks: ["Home page", "Work page", "Contact page"] },
          { title: "Test on a phone and publish", milestoneId: "$live", priority: "Medium", dueDate: day(20), estimateMinutes: 60 },
        ] } },
      ],
      rationale: "A project with three weekly checkpoints, hardest work first.",
    },
    {
      topic: "update",
      person: "Mark the dentist task as done and move the report to the day after tomorrow",
      reply: "Marking the dentist task done and moving the report.",
      actions: [
        { id: "complete_task", params: { taskId: ID_PLACEHOLDER } },
        { id: "update_task", params: { taskId: ID_PLACEHOLDER, dueDate: day(2) } },
      ],
      rationale: "Two small changes to existing tasks.",
    },
    {
      topic: "delete",
      person: "Delete the old brochure task",
      reply: "I'll delete that task. You'll be asked to confirm before it goes.",
      actions: [{ id: "delete_task", params: { taskId: ID_PLACEHOLDER } }],
      rationale: "The person asked for this task to be deleted.",
    },
    {
      topic: "reminder",
      person: "Remind me about the invoice task an hour before it's due",
      reply: "I'll set a reminder on the invoice task.",
      actions: [{ id: "create_reminder", params: { taskId: ID_PLACEHOLDER, enabled: true, timing: "1h_before" } }],
      rationale: "A reminder on an existing task.",
    },
    {
      topic: "ideas",
      person: "Save an idea: a monthly newsletter for my clients",
      reply: "Saved to your ideas.",
      actions: [{ id: "create_idea", params: { title: "Monthly client newsletter", description: "Short update for clients each month.", category: "Work" } }],
      rationale: "Capture the idea as asked.",
    },
    {
      topic: "calendar",
      person: "Plan my day",
      reply: "I'll block time for your two most important tasks, leaving a short break between them.",
      actions: [
        { id: "create_calendar_event", params: { title: "Write the report", start: `${today}T09:00`, end: `${today}T10:30` } },
        { id: "create_calendar_event", params: { title: "Reply to clients", start: `${today}T11:00`, end: `${today}T11:30` } },
      ],
      rationale: "Two focused blocks in free time, the most important first.",
    },
    {
      topic: "report",
      person: "What's due this week?",
      reply: "Looking at your open tasks: the report is due on Thursday and the invoice on Friday. Nothing else is due this week. (This is only an example: always read the real tasks from the snapshot.)",
    },
    {
      topic: "chat",
      person: "Tell me a joke about cats",
      reply: "Why was the cat on the computer? To keep an eye on the mouse! I'm built to help with your Folio workspace, so tasks, projects and plans are where I'm best. Want me to look at what's on your plate today?",
    },
  ];
}

/** An example as the model reads it. */
export function renderExample(example: Example): string {
  const plan = example.actions ? `\n${AI_ACTION_PLAN_OPEN}${JSON.stringify({ actions: example.actions, rationale: example.rationale ?? "" })}${AI_ACTION_PLAN_CLOSE}` : "";
  return `Person: ${example.person}\nYou: ${example.reply}${plan}`;
}

/** The examples for a request: those of its kinds first, then the general ones, up to `limit`. */
export function examplesFor(topics: Topic[], today: string, limit: number, calendar: CalendarAccess = "off"): Example[] {
  // A model is never shown a plan it is not allowed to make.
  const all = examples(today).filter(example => (example.actions ?? []).every(action => calendarActionAllowed(action.id, calendar)));
  const chosen: Example[] = [];
  for (const topic of topics) {
    const match = all.find(example => example.topic === topic);
    if (match && !chosen.includes(match)) chosen.push(match);
  }
  // A request that is only a chat, or that matched one kind, also sees the off-topic example, so that is handled gently.
  const gentle = all.find(example => example.topic === "chat");
  if (gentle && chosen.length < limit && !chosen.includes(gentle)) chosen.push(gentle);
  return chosen.slice(0, limit);
}

/* ------------------------------------------------------------------ */
/* The manual                                                           */
/* ------------------------------------------------------------------ */

export interface ManualInput {
  model: OnDeviceProviderId;
  /** The person's latest message. */
  request: string;
  /** Today in the person's time zone, YYYY-MM-DD. */
  today: string;
  prefs?: Partial<AIPreferences>;
  /** What Folio AI may do with Google Calendar. Left out, nothing. */
  calendar?: CalendarAccess;
  /** Folio AI may ask for a web search (see web-search.ts). */
  searchOn?: boolean;
  /** Text to add before the actions. */
  extra?: string;
}

function who(prefs?: Partial<AIPreferences>): string {
  const name = (prefs?.assistantName || "Folio AI").trim() || "Folio AI";
  const style = prefs?.style ?? "friendly";
  return `You are ${name}, the planner built into Folio, a workspace with projects, milestones, tasks, sub-tasks, ideas, reminders and a calendar. You help the person plan and manage their work in Folio. Your style is ${style}: warm, clear, short. Plain text; no raw formatting marks.`;
}

const RULES_TEXT = `Rules:
- Only help with the person's work, plans and Folio. If they ask about something else, answer in one or two friendly sentences, then say what you are best at and offer one useful thing to do in Folio. Never refuse rudely and never lecture.
- Facts about their workspace come ONLY from the snapshot below. If it is not there, say you cannot see it. Never invent items or ids.
- To change anything, end your reply with ONE plan block. The person approves it before anything changes. Never say something is done before the plan has run.
- Ask a question only if you truly cannot continue without the answer; otherwise decide like a professional and mention your assumption.
- Files the person attaches appear inside <attached-file> tags (a PDF's pages start with [Page N]). Use them as the person's own material. If a file says part of it was left out, tell the person that, and answer only from what you can see.`;

/** The plan block rules, as short as they can be while staying exact. */
function planRules(): string {
  return `The plan block, written on one line:
${AI_ACTION_PLAN_OPEN}{"actions":[{"id":"<action>","params":{…}}],"rationale":"one sentence"}${AI_ACTION_PLAN_CLOSE}
- Valid JSON, double quotes. Dates are YYYY-MM-DD, counted from Today in the snapshot.
- Use ids exactly as the snapshot shows them (the text inside [ ]). For things made earlier in the same plan give "ref":"name" and write "$name" later.
- Titles are short. About 12 actions at most; if the job is bigger, do the first part and say what is left.
- Use only the actions and words listed below. Delete only when asked.`;
}

const ASKING = `To ask the person something, reply with one short sentence and then ${AI_QUESTIONS_OPEN}{"questions":[{"id":"q1","question":"…","options":["…","…"]}]}${AI_QUESTIONS_CLOSE} (no plan block in the same reply).`;

/** The manual for one request. */
export function buildOnDeviceManual(input: ManualInput): string {
  const limits = ONDEVICE_LIMITS[input.model];
  const topics = classifyRequest(input.request);
  const calendar = input.calendar ?? "off";
  const actions = actionsFor(topics, limits.actions, calendar);
  const shown = examplesFor(topics, input.today, limits.examples, calendar);
  const parts = [
    who(input.prefs),
    RULES_TEXT,
    planRules(),
    input.model === "folio-ai" ? ASKING : "",
    input.searchOn ? SEARCH_RULES_SHORT : "",
    input.extra ?? "",
    `Actions you may plan (* required; an id is one from the snapshot or a $ref):\n${describeActions(actions)}`,
    topics.includes("calendar") ? calendarRulesShort(calendar) : "",
    shown.length ? `Examples. Ids and dates here are only examples: always take real ids and dates from the snapshot.\n\n${shown.map(renderExample).join("\n\n")}` : "",
  ];
  return parts.filter(Boolean).join("\n\n");
}
