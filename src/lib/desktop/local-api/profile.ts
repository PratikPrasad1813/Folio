/**
 * A local user's profile and settings, kept on this computer. It answers the same questions as Folio's
 * /api/profile, so the settings, theme and welcome screens work unchanged.
 */
import { DEFAULT_PERSONAL, ONBOARDING_STEPS, personalAddress, validatePersonal } from "@/lib/personalization";
import { isValidTimezone } from "@/lib/timezone";
import { LOCAL_KV_KEYS, setLocalKv } from "@/lib/desktop/local-db";
import { markLocalOnboarded, readLocalUser } from "@/lib/desktop/local-user";
import { preferencesAnswer, savePreferences } from "@/lib/desktop/local-api/ai-preferences";
import { AIRequestError } from "@/lib/folio-ai/errors";
import type { User } from "@/lib/types";

async function requireUser(): Promise<User> {
  const user = await readLocalUser();
  if (!user) throw new AIRequestError("Choose how to use Folio first.", 401, "unauthorized");
  return user;
}

export async function readProfile() {
  const user = await requireUser();
  const assistant = (await preferencesAnswer()).preferences;
  return {
    user,
    personal: { ...DEFAULT_PERSONAL, ...user.personal },
    timezone: user.timezone || "UTC",
    // Reminders and notifications are sent by Folio's server, which a local user does not use.
    notificationsEnabled: false,
    quietHoursEnabled: false,
    assistant,
    // The welcome steps are asked from the start until they are finished or skipped; after that they are only opened from Settings.
    onboardingStep: user.onboardingCompleted ? ONBOARDING_STEPS.length - 1 : 0,
    onboardingCompleted: user.onboardingCompleted,
    linkedProviders: [] as string[],
  };
}

const ALLOWED = ["name", "weeklyGoal", "personal", "timezone", "notificationsEnabled", "quietHoursEnabled", "assistant", "step", "complete", "firstAction", "skipSetup", "guideDismissed"];

function bad(message: string): never {
  throw new AIRequestError(message, 400, "invalid_profile");
}

/** The same checks the server makes, with the same words. */
export async function updateProfile(raw: Record<string, unknown>) {
  const user = await requireUser();
  if (Object.keys(raw).some(key => !ALLOWED.includes(key))) bad("Unknown profile field.");
  let personalPatch: ReturnType<typeof validatePersonal> = {};
  if (raw.personal !== undefined) {
    try { personalPatch = validatePersonal(raw.personal); } catch (error) { bad(error instanceof Error ? error.message : "Those settings are not valid."); }
  }
  if (raw.name !== undefined && (typeof raw.name !== "string" || !raw.name.trim() || raw.name.trim().length > 80 || /[\u0000-\u001f]/.test(raw.name))) bad("Please enter a name using 1–80 characters.");
  if (raw.weeklyGoal !== undefined && (typeof raw.weeklyGoal !== "number" || !Number.isInteger(raw.weeklyGoal) || raw.weeklyGoal < 1 || raw.weeklyGoal > 200)) bad("Your weekly goal must be between 1 and 200.");
  if (raw.timezone !== undefined && !isValidTimezone(raw.timezone)) bad("Choose a valid IANA timezone.");
  for (const key of ["notificationsEnabled", "quietHoursEnabled", "complete", "skipSetup", "guideDismissed", "firstAction"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "boolean") bad("Invalid preference value.");
  }
  if (raw.step !== undefined && (typeof raw.step !== "number" || !Number.isInteger(raw.step) || raw.step < 0 || raw.step >= ONBOARDING_STEPS.length)) bad("Invalid onboarding step.");

  if (raw.assistant !== undefined) {
    if (!raw.assistant || typeof raw.assistant !== "object" || Array.isArray(raw.assistant)) bad("Invalid assistant preferences.");
    const input = raw.assistant as Record<string, unknown>;
    if (Object.keys(input).some(key => !["assistantName", "presentation", "style"].includes(key))) bad("Set model selection from Folio AI settings.");
    await savePreferences(input);
  }

  const personal = { ...DEFAULT_PERSONAL, ...user.personal, ...personalPatch };
  if (personal.gender !== "self") personal.genderDescription = null;
  const name = typeof raw.name === "string" ? raw.name.trim() : user.name;
  const next: User = {
    ...user,
    name,
    weeklyGoal: typeof raw.weeklyGoal === "number" ? raw.weeklyGoal : user.weeklyGoal,
    personal,
    greetingName: personalAddress(name, personal),
    timezone: typeof raw.timezone === "string" ? raw.timezone : user.timezone,
    guideDismissed: typeof raw.guideDismissed === "boolean" ? raw.guideDismissed : user.guideDismissed,
    onboardingCompleted: user.onboardingCompleted,
  };
  await setLocalKv(LOCAL_KV_KEYS.profile, JSON.stringify(next));
  // Finishing the welcome questions, or choosing "smart defaults", means they are not asked again.
  if (raw.complete === true || raw.skipSetup === true) await markLocalOnboarded();
  return readProfile();
}
