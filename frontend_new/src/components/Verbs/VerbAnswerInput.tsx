import { useCallback, useEffect, useId, useRef, useState, type MutableRefObject } from 'react';
import { AlertCircle, Info, Loader2, Volume2, VolumeX } from 'lucide-react';
import { normalizeStr, getAnagramRack } from '../../data/masterVerbsDb';
import { isAdmittedWord, warmVerbFeedbackLexicon } from '../../services/verbFeedbackService';
import { feedbackSoundEnabled, saveFeedbackSoundPreference, prepareFeedbackAudio, playInvalidWordSignal, SOUND_PREFERENCE_EVENT } from '../../utils/verbFeedbackSound';

interface Props {
  rack: string; value: string; solutions: string[]; found: string[];
  inputRef: MutableRefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
  onAnswer: (word: string) => void;
  placeholder?: string;
  knownMessage?: string;
  duplicateMessage?: string;
  accent?: 'emerald' | 'purple';
}
type NoticeKind = 'known' | 'invalid' | 'duplicate' | 'incomplete' | 'checking' | 'unavailable';
interface Notice { word: string; kind: NoticeKind }
const messages: Record<NoticeKind, string> = {
  known: 'Mot admis au Scrabble. Cherche un infinitif.',
  invalid: 'Mot non admis dans notre dictionnaire.',
  duplicate: 'Ce verbe est déjà trouvé. Cherche l’autre infinitif.',
  incomplete: 'Utilise toutes les lettres du tirage.',
  checking: 'Vérification du mot…',
  unavailable: 'Vérification indisponible. Tu peux continuer à chercher.',
};

export function VerbAnswerInput({
  rack, value, solutions, found, inputRef, onChange, onAnswer,
  placeholder = 'Un infinitif…',
  knownMessage,
  duplicateMessage,
  accent = 'emerald',
}: Props) {
  const feedbackId = useId();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [composing, setComposing] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(feedbackSoundEnabled);
  const soundAllowed = useRef(soundEnabled);
  const sequence = useRef(0);
  const mounted = useRef(false);
  const signalled = useRef(new Set<string>());
  const accepted = useRef(new Set<string>());

  useEffect(() => {
    const refresh = () => { const enabled = feedbackSoundEnabled(); soundAllowed.current = enabled; setSoundEnabled(enabled); };
    window.addEventListener(SOUND_PREFERENCE_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener(SOUND_PREFERENCE_EVENT, refresh); window.removeEventListener('storage', refresh); };
  }, []);

  useEffect(() => {
    mounted.current = true;
    warmVerbFeedbackLexicon();
    return () => { mounted.current = false; };
  }, []);

  const complete = (word: string) => word.length === rack.length && getAnagramRack(word) === rack;
  const inspect = useCallback(async (word: string, token: number) => {
    const current = () => mounted.current && token === sequence.current;
    if (!current()) return;
    setNotice({ word, kind: 'checking' });
    try {
      const admitted = await isAdmittedWord(word);
      if (!current()) return;
      setNotice({ word, kind: admitted ? 'known' : 'invalid' });
      if (!admitted && !signalled.current.has(word)) {
        signalled.current.add(word);
        if (soundAllowed.current) playInvalidWordSignal();
      }
    } catch {
      if (current()) setNotice({ word, kind: 'unavailable' });
    }
  }, []);

  useEffect(() => {
    const token = ++sequence.current;
    if (!value || composing || value.length !== rack.length || getAnagramRack(value) !== rack) return;
    if (found.includes(value) || solutions.includes(value)) return;
    const timer = window.setTimeout(() => void inspect(value, token), 500);
    return () => window.clearTimeout(timer);
  }, [value, rack, composing, found, solutions, inspect]);

  const change = (raw: string, isComposing: boolean) => {
    sequence.current++;
    setNotice(null);
    const remaining: Record<string, number> = {};
    for (const letter of rack) remaining[letter] = (remaining[letter] || 0) + 1;
    let candidate = '';
    for (const letter of normalizeStr(raw)) {
      if (remaining[letter]) { candidate += letter; remaining[letter]--; }
    }
    onChange(candidate);
    if (soundAllowed.current) prepareFeedbackAudio();
    if (!isComposing && solutions.includes(candidate) && !found.includes(candidate) && !accepted.current.has(candidate)) {
      accepted.current.add(candidate);
      onAnswer(candidate);
    }
  };
  const submit = () => {
    if (!value || composing) return;
    if (found.includes(value)) { setNotice({ word: value, kind: 'duplicate' }); return; }
    if (solutions.includes(value)) {
      if (!accepted.current.has(value)) { accepted.current.add(value); onAnswer(value); }
      return;
    }
    // Only an explicit submission reaches the parent's error counter.
    onAnswer(value);
    if (!solutions.includes(value)) {
      if (complete(value)) void inspect(value, ++sequence.current);
      else setNotice({ word: value, kind: 'incomplete' });
    }
    inputRef.current?.focus();
  };
  const visible: Notice | null = value && found.includes(value)
    ? { word: value, kind: 'duplicate' }
    : notice?.word === value ? notice : null;
  const known = visible?.kind === 'known';
  const invalid = visible?.kind === 'invalid';
  const fieldStyle = invalid
    ? 'border-orange-500 bg-orange-50 focus:border-orange-600'
    : known
      ? 'border-amber-400 bg-amber-50 focus:border-amber-500'
      : accent === 'purple'
        ? 'border-slate-300 bg-slate-50 focus:border-club-500 focus:bg-white'
        : 'border-slate-300 bg-slate-50 focus:border-emerald-500 focus:bg-white';
  const submitClass = accent === 'purple'
    ? 'shrink-0 whitespace-nowrap rounded-xl bg-club-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-md transition hover:bg-club-700 sm:px-6 sm:py-3.5 sm:text-sm'
    : 'shrink-0 whitespace-nowrap rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-md transition hover:bg-emerald-700 sm:px-6 sm:py-3.5 sm:text-sm';
  const resolvedMessage = (kind: NoticeKind) =>
    kind === 'known' && knownMessage ? knownMessage
    : kind === 'duplicate' && duplicateMessage ? duplicateMessage
    : messages[kind];

  return <form onSubmit={event => { event.preventDefault(); submit(); }} autoComplete="off" className="mx-auto w-full max-w-md" data-testid="verb-answer-form">
    <label htmlFor={`${feedbackId}-input`} className="sr-only">{placeholder}</label>
    <div className="flex w-full items-center gap-1.5 sm:gap-2">
      <input ref={inputRef} id={`${feedbackId}-input`} type="search" name="anagramme-verbe" enterKeyHint="go" data-lpignore="true" data-form-type="other"
        value={value} onChange={event => change(event.target.value, composing || (event.nativeEvent as InputEvent).isComposing)}
        onCompositionStart={() => setComposing(true)} onCompositionEnd={event => { setComposing(false); change(event.currentTarget.value, false); }}
        placeholder={placeholder}
        aria-describedby={feedbackId} aria-invalid={invalid || undefined} translate="no" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
        className={`notranslate min-w-0 flex-1 rounded-xl border-2 px-2.5 py-2.5 text-center text-base font-black uppercase tracking-wider transition-colors focus:outline-none sm:rounded-2xl sm:px-4 sm:py-3.5 sm:text-xl [&::-webkit-search-cancel-button]:appearance-none ${fieldStyle}`}
      />
      <button type="submit" onPointerDown={event => event.preventDefault()} className={submitClass}>Valider</button>
    </div>
    <div className="mt-2 flex items-start gap-2">
    <div className="min-h-10 min-w-0 flex-1" id={feedbackId} role="status" aria-live="polite" aria-atomic="true" data-testid="verb-input-feedback" data-kind={visible?.kind || 'neutral'}>
      {visible && <p className={`flex items-start justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold leading-relaxed ${invalid ? 'border-orange-300 bg-orange-50 text-orange-900' : known ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
        {visible.kind === 'checking' ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" /> : invalid ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <Info className="mt-0.5 h-4 w-4 shrink-0" />}
        <span>{resolvedMessage(visible.kind)}</span>
      </p>}
    </div>
    <button type="button" aria-pressed={soundEnabled} aria-label="Son du parcours" title={soundEnabled ? 'Couper tous les sons' : 'Activer les sons'}
      onPointerDown={event => event.preventDefault()}
      onClick={() => { const enabled = !soundEnabled; setSoundEnabled(enabled); soundAllowed.current = enabled; saveFeedbackSoundPreference(enabled); if (enabled) prepareFeedbackAudio(); inputRef.current?.focus(); }}
      className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-[11px] font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
      {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}<span className="hidden sm:inline">Son</span>
    </button></div>
  </form>;
}
