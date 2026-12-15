import { EngineWorkerClient } from '../engine/WorkerClient';

const membership = new Map<string, boolean>();
const pending = new Map<string, Promise<boolean>>();

export function warmVerbFeedbackLexicon(): void {
  try {
    void EngineWorkerClient.getInstance().initialize().catch(() => {
      // Unavailable lookup must never turn a real word into a negative verdict.
    });
  } catch { /* Worker creation can be unavailable; positive answers still work. */ }
}

export function isAdmittedWord(word: string): Promise<boolean> {
  if (membership.has(word)) return Promise.resolve(membership.get(word)!);
  const existing = pending.get(word);
  if (existing) return existing;
  const operation = EngineWorkerClient.getInstance().lookupWords([word]).then(([admitted]) => {
    membership.set(word, admitted);
    return admitted;
  }).finally(() => pending.delete(word));
  pending.set(word, operation);
  return operation;
}
