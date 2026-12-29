import { MessageTemplate, getDefaultScenarios, DEFAULT_MESSAGE_TEMPLATES } from '../data/defaults';
import { TestScenario } from '../data/scenarios';

const CUSTOM_SCENARIOS_KEY = 'lg_custom_scenarios_v1';
const CUSTOM_MESSAGES_KEY = 'lg_custom_messages_v1';

const hasChromeStorage = (): boolean =>
  typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);

async function readStorage<T>(key: string, fallback: T): Promise<T> {
  if (hasChromeStorage()) {
    const res = await chrome.storage.local.get(key);
    return (res[key] as T) ?? fallback;
  }
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function writeStorage(key: string, value: unknown): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [key]: value });
    return;
  }
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export async function getCustomScenarios(): Promise<TestScenario[]> {
  const list = await readStorage<TestScenario[]>(CUSTOM_SCENARIOS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export async function saveCustomScenarios(list: TestScenario[]): Promise<TestScenario[]> {
  const bounded = list.slice(0, 30);
  await writeStorage(CUSTOM_SCENARIOS_KEY, bounded);
  return bounded;
}

export async function importDefaultCustomScenarios(): Promise<TestScenario[]> {
  const current = await getCustomScenarios();
  const existingIds = new Set(current.map((s) => s.id));
  const merged = [...current, ...getDefaultScenarios().filter((s) => !existingIds.has(s.id))];
  return saveCustomScenarios(merged);
}

export async function getCustomMessageTemplates(): Promise<MessageTemplate[]> {
  const list = await readStorage<MessageTemplate[]>(CUSTOM_MESSAGES_KEY, []);
  return Array.isArray(list) ? list : [];
}

export async function saveCustomMessageTemplates(list: MessageTemplate[]): Promise<MessageTemplate[]> {
  const bounded = list.slice(0, 30);
  await writeStorage(CUSTOM_MESSAGES_KEY, bounded);
  return bounded;
}

export async function importDefaultMessageTemplates(): Promise<MessageTemplate[]> {
  const current = await getCustomMessageTemplates();
  const existingIds = new Set(current.map((m) => m.id));
  const merged = [...current, ...DEFAULT_MESSAGE_TEMPLATES.filter((m) => !existingIds.has(m.id))];
  return saveCustomMessageTemplates(merged);
}
