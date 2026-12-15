/* Murivest Interview Accelerator — public candidate experience (no login).
   Flow: intro (device gate + instructions) → timed assessment → result.
   Adapted from the marketing-site component for TanStack Start:
   fonts (Jost/Cinzel) load via the route head; env via import.meta.env. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  MCQ_COUNT,
  OPTION_LETTERS,
  QUESTION_COUNT,
  SECTIONS,
  TEST_MINUTES,
  scoreAssessment,
  type Answers,
  type Mcq,
  type ProfileQuestion,
  type ScoreResult,
} from "@/lib/interview/questions";

const SUPABASE_URL = (
  (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) || ""
).replace(/\/+$/, "");
const SUPABASE_ANON_KEY =
  (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined) || "";
const STORAGE_KEY = "murivest-interview-accelerator-v1";
const TOTAL_SECONDS = TEST_MINUTES * 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const jost = "mv-jost";
const cinzel = "mv-cinzel";

type Phase = "intro" | "active" | "result" | "blocked";

type BlockedInfo = {
  reason: string;
  reference: string | null;
  submittedAt: string | null;
};

type Violation = { type: string; at: string };

type ResultState = {
  reference: string;
  fullName: string;
  email: string;
  phone: string;
  score: number;
  total: number;
  percent: number;
  band: string;
  bandNote: string;
  perSection: ScoreResult["perSection"];
  secondsUsed: number;
  savedRemote: boolean;
  timeExpired: boolean;
  violations: Violation[];
  duplicate?: boolean;
  submittedAt?: string | null;
};

type SavedState = {
  phase: Phase;
  laptop: boolean | null;
  consent: boolean;
  startedAt: number | null;
  answers: Answers;
  result: ResultState | null;
  violations?: Violation[];
};

function makeReference(): string {
  const t = Date.now().toString(36).toUpperCase().slice(-5);
  const rnd = Math.random().toString(36).toUpperCase().slice(2, 5);
  return `MIA-${t}${rnd}`;
}

type SubmitOutcome = {
  saved: boolean;
  duplicate: boolean;
  reference?: string | undefined;
  submittedAt?: string | null;
};

// Client device fingerprint (browsers expose no MAC address): a hash of
// stable browser/device signals, used server-side to block retakes.
let cachedFingerprint: string | null = null;
function getDeviceFingerprint(): string {
  if (cachedFingerprint) return cachedFingerprint;
  try {
    const parts: string[] = [
      navigator.userAgent,
      navigator.language,
      (navigator.languages ?? []).join(","),
      `${screen.width}x${screen.height}x${screen.colorDepth}`,
      String(new Date().getTimezoneOffset()),
      Intl.DateTimeFormat().resolvedOptions().timeZone ?? "",
      String(navigator.hardwareConcurrency ?? ""),
      String((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? ""),
      navigator.platform ?? "",
    ];
    try {
      const c = document.createElement("canvas");
      c.width = 220;
      c.height = 30;
      const ctx = c.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, 0, 220, 30);
        ctx.fillStyle = "#ffffff";
        ctx.font = "14px Arial";
        ctx.fillText("Murivest fingerprint 0123456789", 4, 20);
        parts.push(c.toDataURL());
      }
    } catch {
      /* canvas unavailable */
    }
    try {
      const gl = document.createElement("canvas").getContext("webgl") as WebGLRenderingContext | null;
      if (gl) {
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        parts.push(
          ext
            ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
            : String(gl.getParameter(gl.RENDERER)),
        );
      }
    } catch {
      /* webgl unavailable */
    }
    let h = 5381;
    const s = parts.join("|");
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    cachedFingerprint = `fp-${h.toString(16).padStart(8, "0")}-${s.length.toString(16)}`;
  } catch {
    cachedFingerprint = "fp-unknown";
  }
  return cachedFingerprint;
}

async function checkInterviewAccess(
  fingerprint: string,
): Promise<{ allowed: boolean; reason?: string; reference?: string | null; submitted_at?: string | null } | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/interview-access`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ fingerprint }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as {
      allowed: boolean;
      reason?: string;
      reference?: string | null;
      submitted_at?: string | null;
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function submitToSupabase(p: {
  reference: string;
  fullName: string;
  email: string;
  phone: string;
  answers: Answers;
  result: ScoreResult;
  secondsUsed: number;
  violations: Violation[];
  keepalive?: boolean;
}): Promise<SubmitOutcome> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return { saved: false, duplicate: false };
  const controller = new AbortController();
  const timer = p.keepalive ? undefined : setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/submit-interview`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        reference: p.reference,
        full_name: p.fullName,
        email: p.email,
        phone: p.phone,
        has_laptop: true,
        score: p.result.score,
        total_possible: p.result.total,
        percentage: p.result.percent,
        band: p.result.band,
        section_scores: p.result.perSection,
        answers: p.answers,
        duration_seconds: p.secondsUsed,
        user_agent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        violations: p.violations,
        device_fingerprint: getDeviceFingerprint(),
      }),
      ...(p.keepalive ? { keepalive: true } : { signal: controller.signal }),
    });
    if (res.ok) {
      const j = (await res.json().catch(() => null)) as { reference?: string; created_at?: string } | null;
      return {
        saved: true,
        duplicate: false,
        reference: typeof j?.reference === "string" ? j.reference : undefined,
        submittedAt: typeof j?.created_at === "string" ? j.created_at : null,
      };
    }
    if (res.status === 409) {
      const j = (await res.json().catch(() => null)) as { reference?: string; submitted_at?: string } | null;
      return {
        saved: true,
        duplicate: true,
        reference: typeof j?.reference === "string" ? j.reference : undefined,
        submittedAt: typeof j?.submitted_at === "string" ? j.submitted_at : null,
      };
    }
    return { saved: false, duplicate: false };
  } catch {
    return { saved: false, duplicate: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function shuffled<T>(arr: readonly T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

type DisplayItem =
  | { kind: "profile"; sectionTitle: string; sectionNumber: number; sectionIntro: string; q: ProfileQuestion }
  | { kind: "mcq"; sectionTitle: string; sectionNumber: number; sectionIntro: string; q: Mcq; perm: number[] };

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="h-[1px] w-8 bg-[#8B7355]" />
      <span className="text-[10px] font-medium uppercase tracking-[0.25em] text-[#8B7355] sm:text-[11px]">
        {children}
      </span>
    </div>
  );
}

const INPUT_CLASS =
  "w-full border border-[#E5E2DC] bg-white px-4 py-3 text-[14px] text-[#2C2C2C] placeholder:text-[#5A5A5A]/50 focus:border-[#8B7355] focus:outline-none focus:ring-1 focus:ring-[#8B7355]";

function QuestionBadge({ n }: { n: number }) {
  return (
    <span className="inline-flex h-7 min-w-[2.5rem] shrink-0 items-center justify-center border border-[#C9A87C] px-2 text-[11px] font-medium text-[#8B7355]">
      Q{n}
    </span>
  );
}

function YesNoButtons({
  value,
  onChange,
  name,
}: {
  value: string | number | undefined;
  onChange: (v: string) => void;
  name: string;
}) {
  return (
    <div className="flex gap-2" role="group" aria-label={name}>
      {["Yes", "No"].map((o) => {
        const selected = value === o;
        return (
          <button
            key={o}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(o)}
            className={`px-8 py-3 text-[12px] font-medium uppercase tracking-[0.15em] transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7355] ${
              selected
                ? "border border-[#0B3D2E] bg-[#0B3D2E] text-[#F8F7F4]"
                : "border border-[#E5E2DC] bg-[#F8F7F4] text-[#5A5A5A] hover:border-[#C9A87C] hover:text-[#2C2C2C]"
            }`}
          >
            {o}
          </button>
        );
      })}
    </div>
  );
}

function McqCard({
  q,
  value,
  onSelect,
  perm,
}: {
  q: Mcq;
  value: number | undefined;
  onSelect: (id: string, idx: number) => void;
  perm?: number[];
}) {
  const displayOrder = perm ?? q.options.map((_, i) => i);
  return (
    <div className="border border-[#E5E2DC] bg-white p-5 sm:p-6">
      <div className="mb-4 flex gap-3">
        <QuestionBadge n={q.number} />
        <p className="tnr text-[15px] leading-[1.7] text-[#2C2C2C]">{q.prompt}</p>
      </div>
      <div className="grid gap-2">
        {displayOrder.map((canonicalIdx, displayIdx) => {
          const opt = q.options[canonicalIdx];
          const selected = value === canonicalIdx;
          return (
            <button
              key={canonicalIdx}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(q.id, canonicalIdx)}
              className={`flex items-start gap-3 px-4 py-3 text-left text-[14px] leading-[1.6] transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7355] ${
                selected
                  ? "border border-[#C9A87C] bg-[#C9A87C]/10 text-[#2C2C2C]"
                  : "border border-[#E5E2DC] bg-[#F8F7F4] text-[#5A5A5A] hover:border-[#C9A87C]/60 hover:text-[#2C2C2C]"
              }`}
            >
              <span
                className={`shrink-0 font-medium ${selected ? "text-[#8B7355]" : "text-[#5A5A5A]"}`}
              >
                {OPTION_LETTERS[displayIdx]})
              </span>
              <span>{opt}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ProfileCard({
  q,
  answers,
  onSet,
}: {
  q: ProfileQuestion;
  answers: Answers;
  onSet: (id: string, v: string | number) => void;
}) {
  const value = answers[q.id];
  const textValue = typeof value === "string" ? value : "";

  return (
    <div className="border border-[#E5E2DC] bg-white p-5 sm:p-6">
      <div className="mb-4 flex gap-3">
        <QuestionBadge n={q.number} />
        <div>
          <p className="tnr text-[15px] leading-[1.7] text-[#2C2C2C]">
            {q.label}
            {q.required && <span className="ml-1 text-[#8B7355]">*</span>}
          </p>
          {q.help && (
            <p className="mt-1 text-[12px] uppercase tracking-[0.1em] text-[#5A5A5A]">{q.help}</p>
          )}
        </div>
      </div>

      {q.kind === "text" && (
        <input
          type="text"
          className={INPUT_CLASS}
          placeholder={q.placeholder}
          value={textValue}
          onChange={(e) => onSet(q.id, e.target.value)}
          autoComplete="name"
        />
      )}

      {q.kind === "email" && (
        <input
          type="email"
          className={INPUT_CLASS}
          placeholder={q.placeholder}
          value={textValue}
          onChange={(e) => onSet(q.id, e.target.value)}
          autoComplete="email"
        />
      )}

      {q.kind === "tel" && (
        <input
          type="tel"
          className={INPUT_CLASS}
          placeholder={q.placeholder}
          value={textValue}
          onChange={(e) => onSet(q.id, e.target.value)}
          autoComplete="tel"
        />
      )}

      {q.kind === "long" && (
        <div>
          <textarea
            rows={3}
            className={`${INPUT_CLASS} resize-y`}
            placeholder={q.placeholder}
            maxLength={q.maxLength}
            value={textValue}
            onChange={(e) => onSet(q.id, e.target.value)}
          />
          {q.maxLength && (
            <p className="mt-1 text-right text-[11px] text-[#5A5A5A]">
              {textValue.length}/{q.maxLength}
            </p>
          )}
        </div>
      )}

      {q.kind === "yesno" && (
        <YesNoButtons
          name={q.label}
          value={value}
          onChange={(v) => onSet(q.id, v)}
        />
      )}

      {q.kind === "yesno_text" && (
        <div className="grid gap-3">
          <YesNoButtons
            name={q.label}
            value={value}
            onChange={(v) => onSet(q.id, v)}
          />
          <input
            type="text"
            className={INPUT_CLASS}
            placeholder={q.placeholder}
            maxLength={q.maxLength}
            value={typeof answers[`${q.id}_reason`] === "string" ? (answers[`${q.id}_reason`] as string) : ""}
            onChange={(e) => onSet(`${q.id}_reason`, e.target.value)}
          />
        </div>
      )}

      {q.kind === "scale" && (
        <div className="grid grid-cols-10 gap-1.5">
          {(q.options ?? []).map((o, i) => {
            const selected = value === i + 1;
            return (
              <button
                key={o}
                type="button"
                aria-pressed={selected}
                onClick={() => onSet(q.id, i + 1)}
                className={`flex h-10 items-center justify-center border text-[13px] font-medium transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7355] ${
                  selected
                    ? "border-[#0B3D2E] bg-[#0B3D2E] text-[#F8F7F4]"
                    : "border-[#E5E2DC] bg-[#F8F7F4] text-[#5A5A5A] hover:border-[#C9A87C] hover:text-[#2C2C2C]"
                }`}
              >
                {o}
              </button>
            );
          })}
        </div>
      )}

      {q.kind === "select" && (
        <select
          className={`${INPUT_CLASS} appearance-none`}
          value={textValue}
          onChange={(e) => onSet(q.id, e.target.value)}
        >
          <option value="">Select an answer…</option>
          {(q.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export function InterviewAccelerator() {
  const [hydrated, setHydrated] = useState(false);
  const [phase, setPhase] = useState<Phase>("intro");
  const [laptop, setLaptop] = useState<boolean | null>(null);
  const [consent, setConsent] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [result, setResult] = useState<ResultState | null>(null);
  const [blockedInfo, setBlockedInfo] = useState<BlockedInfo | null>(null);
  const [now, setNow] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittedRef = useRef(false);
  const answersRef = useRef<Answers>({});
  const startedAtRef = useRef<number | null>(null);
  const violationsRef = useRef<Violation[]>([]);
  const fullscreenArmedRef = useRef(false);
  const [violations, setViolations] = useState<Violation[]>([]);
  const [attemptSeed, setAttemptSeed] = useState<number | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);

  const persist = useCallback((s: SavedState) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    } catch {
      /* storage unavailable — keep going */
    }
  }, []);

  const recordViolation = useCallback((type: string) => {
    const v: Violation = { type, at: new Date().toISOString() };
    violationsRef.current = [...violationsRef.current, v];
    setViolations(violationsRef.current);
    return v;
  }, []);

  const finalize = useCallback(
    async (ans: Answers, started: number | null, expired: boolean) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      const r = scoreAssessment(ans);
      const secondsUsed = started
        ? Math.min(TOTAL_SECONDS, Math.max(0, Math.round((Date.now() - started) / 1000)))
        : 0;
      const reference = makeReference();
      const fullName = typeof ans["q1"] === "string" ? ans["q1"] : "";
      const email = typeof ans["q2"] === "string" ? ans["q2"] : "";
      const phone = typeof ans["q3"] === "string" ? ans["q3"] : "";
      const outcome = await submitToSupabase({
        reference,
        fullName,
        email,
        phone,
        answers: ans,
        result: r,
        secondsUsed,
        violations: violationsRef.current,
      });
      setResult({
        reference: outcome.reference ?? reference,
        fullName,
        email,
        phone,
        score: r.score,
        total: r.total,
        percent: r.percent,
        band: r.band,
        bandNote: r.bandNote,
        perSection: r.perSection,
        secondsUsed,
        savedRemote: outcome.saved,
        duplicate: outcome.duplicate,
        submittedAt: outcome.submittedAt ?? null,
        timeExpired: expired,
        violations: violationsRef.current,
      });
      setSubmitting(false);
      setConfirmOpen(false);
      try {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      } catch {
        /* fullscreen exit unavailable */
      }
      setPhase("result");
      window.scrollTo({ top: 0 });
    },
    [],
  );

  // Page-exit submission (tab close / navigation away): fires a keepalive
  // POST so the answers + violations still reach the server, then records
  // the result locally so reopening shows only the completion screen.
  const submitKeepalive = useCallback(async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    const ans = answersRef.current;
    const started = startedAtRef.current;
    const r = scoreAssessment(ans);
    const secondsUsed = started
      ? Math.min(TOTAL_SECONDS, Math.max(0, Math.round((Date.now() - started) / 1000)))
      : 0;
    const reference = makeReference();
    const fullName = typeof ans["q1"] === "string" ? ans["q1"] : "";
    const email = typeof ans["q2"] === "string" ? ans["q2"] : "";
    const phone = typeof ans["q3"] === "string" ? ans["q3"] : "";
    const outcome = await submitToSupabase({
      reference,
      fullName,
      email,
      phone,
      answers: ans,
      result: r,
      secondsUsed,
      violations: violationsRef.current,
      keepalive: true,
    });
    try {
      const localResult: ResultState = {
        reference: outcome.reference ?? reference,
        fullName,
        email,
        phone,
        score: r.score,
        total: r.total,
        percent: r.percent,
        band: r.band,
        bandNote: r.bandNote,
        perSection: r.perSection,
        secondsUsed,
        savedRemote: outcome.saved,
        duplicate: outcome.duplicate,
        submittedAt: outcome.submittedAt ?? null,
        timeExpired: false,
        violations: violationsRef.current,
      };
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          phase: "result",
          laptop: true,
          consent: true,
          startedAt: started,
          answers: ans,
          result: localResult,
          violations: violationsRef.current,
        } satisfies SavedState),
      );
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const s = JSON.parse(raw) as SavedState;
        setLaptop(s.laptop ?? null);
        setConsent(Boolean(s.consent));
        setAnswers(s.answers && typeof s.answers === "object" ? s.answers : {});
        answersRef.current = s.answers && typeof s.answers === "object" ? s.answers : {};
        violationsRef.current = [...(s.violations ?? [])];
        setViolations(violationsRef.current);
        if (s.phase === "result" && s.result) {
          submittedRef.current = true;
          setResult(s.result);
          setPhase("result");
        } else if (s.phase === "active" && typeof s.startedAt === "number") {
          // One attempt only: reloading/reopening mid-exam terminates it and
          // submits whatever was autosaved, with a recorded violation.
          startedAtRef.current = s.startedAt;
          recordViolation("page_reload");
          finalize(answersRef.current, s.startedAt, false);
        }
      }
    } catch {
      /* corrupt state — start fresh */
    }
    setHydrated(true);
  }, [finalize, recordViolation]);

  useEffect(() => {
    if (!hydrated) return;
    persist({ phase, laptop, consent, startedAt, answers, result, violations });
  }, [hydrated, phase, laptop, consent, startedAt, answers, result, violations, persist]);

  useEffect(() => {
    if (phase !== "active") return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [phase]);

  const remainingSeconds = useMemo(() => {
    if (phase !== "active" || !startedAt) return TOTAL_SECONDS;
    return Math.max(0, TOTAL_SECONDS - Math.floor((now - startedAt) / 1000));
  }, [phase, startedAt, now]);

  useEffect(() => {
    if (phase === "active" && startedAt && remainingSeconds <= 0 && !submittedRef.current) {
      finalize(answers, startedAt, true);
    }
  }, [phase, startedAt, remainingSeconds, answers, finalize]);

  useEffect(() => {
    if (phase !== "active") return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [phase]);

  const setAnswer = useCallback((id: string, v: string | number) => {
    setAnswers((prev) => {
      const next = { ...prev, [id]: v };
      answersRef.current = next;
      return next;
    });
  }, []);

  // Strict examination lockdown while the attempt is live: leaving the tab,
  // window, page or full-screen — or navigating back — records a violation
  // and submits the attempt immediately (one attempt only, no resume).
  useEffect(() => {
    if (phase !== "active") return;
    const graceUntil = (startedAtRef.current ?? Date.now()) + 1500;
    const withinGrace = () => Date.now() < graceUntil;
    const submitForViolation = (type: string) => {
      if (submittedRef.current || withinGrace()) return;
      recordViolation(type);
      void finalize(answersRef.current, startedAtRef.current, false);
    };
    let blurTimer: number | undefined;
    const onVis = () => {
      if (document.hidden) submitForViolation("tab_switch");
    };
    const onBlur = () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => submitForViolation("window_blur"), 800);
    };
    const onFocus = () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      blurTimer = undefined;
    };
    const onFs = () => {
      if (fullscreenArmedRef.current && !document.fullscreenElement) {
        submitForViolation("fullscreen_exit");
      }
    };
    const onPop = () => submitForViolation("back_navigation");
    const onPageHide = () => {
      if (submittedRef.current || withinGrace()) return;
      recordViolation("page_exit");
      void submitKeepalive();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("popstate", onPop);
    window.addEventListener("pagehide", onPageHide);
    window.history.pushState({ mvLocked: true }, "");
    return () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [phase, finalize, recordViolation, submitKeepalive]);

  const { answeredCount, answeredMcqCount, missingProfile } = useMemo(() => {
    let answeredAll = 0;
    let answeredMcq = 0;
    const missing: string[] = [];
    for (const s of SECTIONS) {
      for (const q of s.profile ?? []) {
        const v = answers[q.id];
        let ok: boolean;
        if (q.kind === "yesno" || q.kind === "yesno_text") {
          ok = v === "Yes" || v === "No";
        } else if (typeof v === "string") {
          ok = v.trim().length > 0;
        } else {
          ok = typeof v === "number" && Number.isFinite(v);
        }
        if (q.kind === "email" && ok && !EMAIL_RE.test(String(v))) ok = false;
        if (ok) answeredAll += 1;
        else if (q.required) missing.push(`Q${q.number} — ${q.label}`);
      }
      for (const q of s.mcqs ?? []) {
        if (typeof answers[q.id] === "number") {
          answeredAll += 1;
          answeredMcq += 1;
        }
      }
    }
    return {
      answeredCount: answeredAll,
      answeredMcqCount: answeredMcq,
      missingProfile: missing,
    };
  }, [answers]);

  // One question at a time: MCQs are shuffled within each section and their
  // options shuffled per attempt. Answers are always stored as the canonical
  // option index, so scoring and the admin breakdown are unaffected.
  const displayList = useMemo<DisplayItem[]>(() => {
    const items: DisplayItem[] = [];
    for (const s of SECTIONS) {
      for (const q of s.profile ?? []) {
        items.push({
          kind: "profile",
          sectionTitle: s.title,
          sectionNumber: s.number,
          sectionIntro: s.intro,
          q,
        });
      }
      const mcqs = attemptSeed ? shuffled(s.mcqs ?? []) : (s.mcqs ?? []);
      for (const q of mcqs) {
        const identity = q.options.map((_, i) => i);
        items.push({
          kind: "mcq",
          sectionTitle: s.title,
          sectionNumber: s.number,
          sectionIntro: s.intro,
          q,
          perm: attemptSeed ? shuffled(identity) : identity,
        });
      }
    }
    return items;
  }, [attemptSeed]);

  const currentItem = displayList[Math.min(currentIdx, displayList.length - 1)];
  const isFirstInSection =
    !currentItem ||
    currentIdx === 0 ||
    displayList[currentIdx - 1]?.sectionNumber !== currentItem.sectionNumber;
  const isLast = currentIdx >= displayList.length - 1;

  useEffect(() => {
    if (phase === "active") window.scrollTo({ top: 0 });
  }, [currentIdx, phase]);

  const unansweredMcq = MCQ_COUNT - answeredMcqCount;
  const progressPct = Math.round((answeredCount / QUESTION_COUNT) * 100);
  const timerWarning = remainingSeconds <= 300;
  const timerText = `${String(Math.floor(remainingSeconds / 60)).padStart(2, "0")}:${String(
    remainingSeconds % 60,
  ).padStart(2, "0")}`;

  const startAssessment = async () => {
    if (laptop !== true || !consent) return;
    // One-attempt gate: refuse to start if this device (or the network behind
    // it — the server sees the real IP) already recorded an attempt. Email and
    // phone are enforced again server-side at submission, once known.
    const gate = await checkInterviewAccess(getDeviceFingerprint());
    if (gate && !gate.allowed) {
      setBlockedInfo({
        reason: gate.reason ?? "device",
        reference: gate.reference ?? null,
        submittedAt: gate.submitted_at ?? null,
      });
      setPhase("blocked");
      window.scrollTo({ top: 0 });
      return;
    }
    violationsRef.current = [];
    setViolations([]);
    answersRef.current = answers;
    const startTs = Date.now();
    startedAtRef.current = startTs;
    setStartedAt(startTs);
    setNow(startTs);
    setAttemptSeed(startTs);
    setCurrentIdx(0);
    setPhase("active");
    window.scrollTo({ top: 0 });
    // Full-screen enforcement (best effort: some mobile browsers refuse it).
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      /* fullscreen unavailable on this device/browser */
    }
    fullscreenArmedRef.current = Boolean(document.fullscreenElement);
  };

  const requestSubmit = () => {
    if (unansweredMcq > 0 || missingProfile.length > 0) {
      setConfirmOpen(true);
      return;
    }
    finalize(answers, startedAt, false);
  };

  // Readable, self-contained HTML result file: opens in any phone/computer
  // browser, and its Print button lets the candidate save a PDF anywhere.
  const downloadResult = () => {
    if (!result) return;
    const esc = (s: unknown) =>
      String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const profileRows = (SECTIONS[0]?.profile ?? [])
      .map((q) => {
        const v = answers[q.id];
        const reason =
          typeof answers[`${q.id}_reason`] === "string" ? ` — ${String(answers[`${q.id}_reason`])}` : "";
        return `<tr><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#64748b;width:38%;vertical-align:top;">Q${q.number} · ${esc(q.label)}</td><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#1e293b;">${esc(v === undefined || v === "" ? "—" : v)}${esc(reason)}</td></tr>`;
      })
      .join("");
    const sectionRows = result.perSection
      .map((s, idx) => {
        const pct = s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0;
        return `<tr><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#1e293b;">S${idx + 2} · ${esc(s.title)}</td><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#1e293b;text-align:right;">${s.correct} / ${s.total}</td><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;width:110px;"><div style="height:6px;background:#e2e8f0;border-radius:3px;"><div style="height:6px;width:${pct}%;background:#2563eb;border-radius:3px;"></div></div></td></tr>`;
      })
      .join("");
    const resultViolations = result.violations ?? [];
    const violationsHtml =
      resultViolations.length > 0
        ? `<div style="background:#fef2f2;border-left:4px solid #dc2626;border-radius:0 8px 8px 0;padding:16px 18px;margin:20px 0;">
            <p style="margin:0 0 8px;font-weight:700;color:#991b1b;font-size:14px;">Examination rule violations recorded</p>
            <p style="margin:0;color:#7f1d1d;font-size:14px;line-height:1.6;">${resultViolations
              .map((v) => `${esc(v.type.replace(/_/g, " "))} (${esc(new Date(v.at).toLocaleString())})`)
              .join("<br>")}</p>
          </div>`
        : "";
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Murivest Interview Accelerator — Result ${esc(result.reference)}</title>
<style>
  body { margin:0; padding:24px 12px; background:#e8eef5; font-family:'Segoe UI',-apple-system,BlinkMacSystemFont,Arial,sans-serif; color:#1e293b; }
  .card { max-width:680px; margin:0 auto; background:#fff; border:1px solid #d7e1ee; border-radius:12px; overflow:hidden; }
  .head { background:#eff6ff; border-bottom:3px solid #2563eb; padding:26px 28px; text-align:center; }
  .body { padding:26px 28px 30px; }
  h1 { font-size:22px; margin:6px 0 2px; color:#1e3a8a; }
  h2 { font-size:16px; margin:26px 0 10px; color:#1e3a8a; }
  table { width:100%; border-collapse:collapse; font-size:14px; }
  .btn { display:inline-block; background:#2563eb; color:#fff; border:0; border-radius:8px; padding:12px 26px; font-size:14px; font-weight:600; cursor:pointer; }
  @media print { .noprint { display:none !important; } body { background:#fff; padding:0; } .card { border:0; border-radius:0; } }
</style>
</head>
<body>
<div class="card">
  <div class="head">
    <div style="font-size:19px;font-weight:700;letter-spacing:0.22em;color:#1e3a8a;">MURIVEST</div>
    <div style="margin-top:4px;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#5b8cc4;">Interview Accelerator — Result</div>
  </div>
  <div class="body">
    <p style="margin:0 0 4px;" class="noprint">Your copy of your assessment result. Use the button below to print it or save it as a PDF.</p>
    <p style="margin:0 0 18px;"><button class="btn noprint" onclick="window.print()">Print / Save as PDF</button></p>
    <table>
      <tr><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#64748b;width:38%;">Reference</td><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;">${esc(result.reference)}</td></tr>
      <tr><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#64748b;">Candidate</td><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${esc(result.fullName || "—")}</td></tr>
      <tr><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#64748b;">Email</td><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${esc(result.email || "—")}</td></tr>
      <tr><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#64748b;">Phone</td><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${esc(result.phone || "—")}</td></tr>
      <tr><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#64748b;">Generated</td><td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">${esc(new Date().toLocaleString())}</td></tr>
    </table>
    <div style="background:#eff6ff;border-left:4px solid #2563eb;border-radius:0 8px 8px 0;padding:18px 20px;margin-top:22px;">
      <p style="margin:0;font-size:15px;color:#334155;">Score</p>
      <p style="margin:4px 0 2px;font-size:30px;font-weight:700;color:#1e3a8a;">${result.score} <span style="font-size:17px;color:#64748b;">/ ${result.total} (${result.percent}%)</span></p>
      <p style="margin:0;font-size:14px;color:#334155;">Band: <strong>${esc(result.band)}</strong> · Time used: ${Math.floor(result.secondsUsed / 60)}m ${result.secondsUsed % 60}s of ${TEST_MINUTES}m</p>
      <p style="margin:10px 0 0;font-size:13px;color:#64748b;">${esc(result.bandNote)}</p>
    </div>
    <h2>Section breakdown</h2>
    <table>${sectionRows}</table>
    <h2>Your screening answers (Section 1)</h2>
    <table>${profileRows}</table>
    ${violationsHtml}
    <p style="margin-top:26px;font-size:13px;line-height:1.7;color:#64748b;">What happens next: Murivest HR is reviewing your application and will email you within 24–48 hours with the outcome and next steps. Please quote reference <strong style="color:#1e293b;">${esc(result.reference)}</strong> in any correspondence.</p>
    <p style="margin-top:18px;border-top:1px solid #e2e8f0;padding-top:14px;font-size:11px;letter-spacing:0.05em;color:#94a3b8;text-align:center;">MURIVEST GROUP LTD — CONFIDENTIAL · DO NOT DISTRIBUTE</p>
  </div>
</div>
</body>
</html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${result.reference}-murivest-result.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main
      className={`${jost} min-h-screen bg-[#F8F7F4] text-[#2C2C2C] antialiased selection:bg-[#8B7355]/20`}
      style={phase === "active" ? { userSelect: "none" } : undefined}
      onCopy={
        phase === "active"
          ? (e) => {
              e.preventDefault();
              recordViolation("copy_blocked");
            }
          : undefined
      }
      onCut={
        phase === "active"
          ? (e) => {
              e.preventDefault();
              recordViolation("cut_blocked");
            }
          : undefined
      }
      onPaste={
        phase === "active"
          ? (e) => {
              e.preventDefault();
              recordViolation("paste_blocked");
            }
          : undefined
      }
      onContextMenu={
        phase === "active"
          ? (e) => {
              e.preventDefault();
              recordViolation("right_click_blocked");
            }
          : undefined
      }
    >
      <style>{`
        .mv-jost { font-family: 'Jost', 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif; }
        .mv-cinzel { font-family: 'Cinzel', 'Libre Baskerville', Georgia, serif; }
        .tnr { font-family: Georgia, 'Times New Roman', Times, serif; }
        .seasons { font-family: 'Libre Baskerville', Georgia, 'Times New Roman', serif; }
      `}</style>

      {phase === "intro" && (
        <div className="mx-auto max-w-[860px] px-6 py-16 sm:px-8 lg:py-24">
          <p className={`${cinzel} text-sm uppercase tracking-[0.3em] text-[#8B7355]`}>
            Murivest
          </p>
          <div className="mt-4 h-px w-16 bg-[#C9A87C]/60" />

          <h1 className="seasons mt-10 text-4xl leading-[1.15] text-[#2C2C2C] sm:text-5xl">
            Murivest Interview Accelerator
          </h1>
          <p className="tnr mt-6 max-w-2xl text-[15px] leading-[1.9] text-[#5A5A5A] sm:text-[16px]">
            This is a comprehensive {TEST_MINUTES}-minute, {QUESTION_COUNT}-question assessment designed to filter for
            candidates who possess the intellectual horsepower, sales instinct, and work ethic
            required for a commission-based role at Murivest.
          </p>

          <dl className="mt-10 grid grid-cols-2 gap-px border border-[#E5E2DC] bg-[#E5E2DC] sm:grid-cols-4">
            {[
              { v: `${TEST_MINUTES} minutes`, l: "Timed assessment" },
              { v: `${QUESTION_COUNT} questions`, l: "7 sections" },
              { v: `${MCQ_COUNT} auto-scored`, l: "Instant result" },
              { v: "1 attempt", l: "Single sitting" },
            ].map((f) => (
              <div key={f.l} className="bg-white px-5 py-6 text-center">
                <dt className="seasons text-xl text-[#2C2C2C]">{f.v}</dt>
                <dd className="mt-2 text-[10px] font-medium uppercase tracking-[0.2em] text-[#5A5A5A]">
                  {f.l}
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-12 border border-[#E5E2DC] bg-white p-6 sm:p-8">
            <Eyebrow>Instructions for the candidate</Eyebrow>
            <ol className="tnr mt-5 list-decimal space-y-3 pl-5 text-[14px] leading-[1.8] text-[#2C2C2C]">
              <li>You have {TEST_MINUTES} minutes to complete {QUESTION_COUNT} questions.</li>
              <li>
                This test is designed to be fast-paced. Do not dwell on any single question.
              </li>
              <li>You are not permitted to use AI, search engines, or calculators.</li>
              <li>
                Answer honestly. The first 10 questions are for screening; the remaining 90 test
                your cognitive ability, grammar, math, sales psychology, and real estate knowledge.
              </li>
            </ol>
          </div>

          <div className="mt-8 border border-[#E5E2DC] bg-white p-6 sm:p-8">
            <Eyebrow>Device requirement — mandatory</Eyebrow>
            <h2 className="seasons mt-4 text-2xl text-[#2C2C2C]">Do you have a laptop?</h2>
            <p className="tnr mt-3 text-[14px] leading-[1.8] text-[#5A5A5A]">
              A personal laptop is a mandatory requirement for this role — the daily workflow
              (listings, publishing, client responses) runs on it. You must answer Yes to
              proceed with the assessment.
            </p>
            <div className="mt-5">
              <YesNoButtons
                name="Do you have a laptop?"
                value={laptop === true ? "Yes" : laptop === false ? "No" : undefined}
                onChange={(v) => setLaptop(v === "Yes")}
              />
            </div>
            {laptop === false && (
              <div className="mt-5 border border-red-300 bg-red-50 p-4">
                <p className="text-[13px] font-medium uppercase tracking-[0.15em] text-red-700">
                  Unable to proceed
                </p>
                <p className="tnr mt-2 text-[14px] leading-[1.7] text-red-700">
                  This role requires a personal laptop. Unfortunately, candidates without a
                  laptop cannot proceed with this assessment. If your circumstances change, you
                  are welcome to return.
                </p>
              </div>
            )}
          </div>

          <div className="mt-8 border border-[#E5E2DC] bg-white p-6 sm:p-8">
            <Eyebrow>Before you begin</Eyebrow>
            <ul className="tnr mt-4 space-y-2 text-[14px] leading-[1.8] text-[#5A5A5A]">
              <li>· The timer starts the moment you click Start and cannot be paused.</li>
              <li>
                · <span className="font-medium text-[#2C2C2C]">One attempt only.</span> Once
                started, the attempt cannot be paused, restarted or reopened.
              </li>
              <li>
                · Stay on this page and keep this tab focused. Switching tabs or apps, minimising
                the window, going back, refreshing, or closing the browser automatically submits
                or terminates your attempt.
              </li>
              <li>
                · Copying questions, pasting answers, right-clicking, screenshots and AI tools
                are prohibited — attempts are recorded as violations for administrative review.
              </li>
              <li>
                · Your email, phone, network address and device are recorded — one attempt per
                candidate only. Retaking from another browser, device or network is blocked.
              </li>
              <li>· At 0:00 the assessment submits automatically with whatever is answered.</li>
            </ul>

            <label className="mt-6 flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#0B3D2E]"
              />
              <span className="tnr text-[14px] leading-[1.7] text-[#2C2C2C]">
                I confirm I will complete this assessment alone, in one sitting, without AI tools,
                search engines, calculators or help from anyone. I understand that switching tabs
                or apps, leaving, refreshing or going back on this page, or exiting full-screen
                automatically submits my single attempt, and that violations are recorded. I
                understand my email, phone, network address and device are recorded to enforce
                the one-attempt rule — retakes are blocked.
              </span>
            </label>

            <button
              type="button"
              onClick={startAssessment}
              disabled={laptop !== true || !consent}
              className="mt-8 inline-flex items-center justify-center bg-[#0B3D2E] px-10 py-4 text-[11px] font-medium uppercase tracking-[0.2em] text-[#F8F7F4] transition-colors duration-500 hover:bg-[#17251D] disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7355] focus-visible:ring-offset-2"
            >
              Start the assessment
            </button>
            {laptop !== true && (
              <p className="mt-3 text-[12px] uppercase tracking-[0.15em] text-[#5A5A5A]">
                Answer &ldquo;Yes&rdquo; to the laptop question to unlock the Start button.
              </p>
            )}
          </div>
        </div>
      )}

      {phase === "active" && (
        <div>
          <div className="sticky top-0 z-40 border-b border-[#C9A87C]/30 bg-[#17251D] text-white">
            <div className="mx-auto flex max-w-[1100px] items-center gap-4 px-4 py-3 sm:px-6">
              <p className="hidden text-[10px] uppercase tracking-[0.25em] text-white/70 sm:block">
                Murivest&nbsp;Interview&nbsp;Accelerator
              </p>
              <div className="flex-1">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.2em] text-white/60">
                  <span>
                    {answeredCount}/{QUESTION_COUNT} answered
                  </span>
                  <span>{progressPct}%</span>
                </div>
                <div className="mt-1 h-[3px] w-full bg-white/10">
                  <div
                    className="h-[3px] bg-[#C9A87C] transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
              <div
                className={`text-right ${timerWarning ? "animate-pulse text-red-300" : "text-[#C9A87C]"}`}
                aria-live="polite"
              >
                <p className="text-[9px] uppercase tracking-[0.2em] text-white/50">
                  {timerWarning ? "Hurry" : "Time left"}
                </p>
                <p className="text-xl font-medium tabular-nums leading-none">{timerText}</p>
              </div>
              <button
                type="button"
                onClick={requestSubmit}
                disabled={submitting}
                className="border border-white/40 px-4 py-2 text-[10px] font-medium uppercase tracking-[0.2em] text-[#F8F7F4] transition-colors duration-300 hover:border-[#C9A87C] hover:text-[#C9A87C] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A87C] sm:px-6"
              >
                Submit
              </button>
            </div>
          </div>

          <div className="mx-auto max-w-[860px] px-4 py-10 sm:px-6 lg:py-14">
            {currentItem && (
              <>
                <div className="mb-6">
                  <Eyebrow>
                    Section {currentItem.sectionNumber} · {currentItem.sectionTitle}
                  </Eyebrow>
                  {isFirstInSection && (
                    <p className="tnr mt-2 text-[14px] text-[#5A5A5A]">
                      {currentItem.sectionIntro}
                    </p>
                  )}
                </div>

                {currentItem.kind === "profile" ? (
                  <ProfileCard q={currentItem.q} answers={answers} onSet={setAnswer} />
                ) : (
                  <McqCard
                    q={currentItem.q}
                    perm={currentItem.perm}
                    value={
                      typeof answers[currentItem.q.id] === "number"
                        ? (answers[currentItem.q.id] as number)
                        : undefined
                    }
                    onSelect={setAnswer}
                  />
                )}

                <div className="mt-8 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="border border-[#0B3D2E] px-6 py-3 text-[11px] font-medium uppercase tracking-[0.2em] text-[#0B3D2E] transition-colors duration-300 hover:bg-[#0B3D2E] hover:text-[#F8F7F4] disabled:cursor-not-allowed disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7355]"
                  >
                    Back
                  </button>
                  <p className="text-center text-[11px] font-medium uppercase tracking-[0.2em] text-[#5A5A5A]">
                    Question {currentIdx + 1} of {QUESTION_COUNT}
                  </p>
                  {isLast ? (
                    <button
                      type="button"
                      onClick={requestSubmit}
                      disabled={submitting}
                      className="bg-[#0B3D2E] px-6 py-3 text-[11px] font-medium uppercase tracking-[0.2em] text-[#F8F7F4] transition-colors duration-300 hover:bg-[#17251D] disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7355]"
                    >
                      Submit assessment
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentIdx((i) => Math.min(displayList.length - 1, i + 1))
                      }
                      className="bg-[#0B3D2E] px-6 py-3 text-[11px] font-medium uppercase tracking-[0.2em] text-[#F8F7F4] transition-colors duration-300 hover:bg-[#17251D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7355]"
                    >
                      Next question
                    </button>
                  )}
                </div>

                <p className="mt-5 text-center text-[11px] uppercase tracking-[0.15em] text-[#5A5A5A]">
                  One question at a time · {answeredCount} answered · leaving this page submits
                  your attempt
                </p>
              </>
            )}
          </div>

          {confirmOpen && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-[#17251D]/70 px-4"
              role="dialog"
              aria-modal="true"
              aria-label="Confirm submission"
            >
              <div className="w-full max-w-lg border border-[#E5E2DC] bg-white p-6 sm:p-8">
                <h3 className="seasons text-2xl text-[#2C2C2C]">Submit with blanks?</h3>
                <div className="tnr mt-4 space-y-2 text-[14px] leading-[1.7] text-[#2C2C2C]">
                  {unansweredMcq > 0 && (
                    <p>
                      <span className="font-medium">{unansweredMcq}</span> scored question
                      {unansweredMcq === 1 ? "" : "s"} still unanswered — they will score zero.
                    </p>
                  )}
                  {missingProfile.length > 0 && (
                    <div>
                      <p className="font-medium">Required screening fields still blank:</p>
                      <ul className="mt-1 list-disc pl-5 text-[13px] text-[#5A5A5A]">
                        {missingProfile.slice(0, 6).map((m) => (
                          <li key={m}>{m}</li>
                        ))}
                        {missingProfile.length > 6 && <li>… and {missingProfile.length - 6} more</li>}
                      </ul>
                    </div>
                  )}
                  <p className="text-[13px] text-[#5A5A5A]">
                    Time remaining: {timerText}. Submitting ends the attempt permanently.
                  </p>
                </div>
                <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(false)}
                    className="flex-1 border border-[#0B3D2E] px-6 py-3 text-[11px] font-medium uppercase tracking-[0.2em] text-[#0B3D2E] transition-colors duration-300 hover:bg-[#0B3D2E] hover:text-[#F8F7F4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7355]"
                  >
                    Keep answering
                  </button>
                  <button
                    type="button"
                    onClick={() => finalize(answers, startedAt, false)}
                    className="flex-1 bg-[#0B3D2E] px-6 py-3 text-[11px] font-medium uppercase tracking-[0.2em] text-[#F8F7F4] transition-colors duration-300 hover:bg-[#17251D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7355] focus-visible:ring-offset-2"
                  >
                    Submit anyway
                  </button>
                </div>
              </div>
            </div>
          )}

          {submitting && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17251D]/80 px-4">
              <div className="border border-[#C9A87C]/40 bg-[#17251D] px-8 py-6 text-center text-white">
                <p className="seasons text-2xl text-[#C9A87C]">Time is up</p>
                <p className="tnr mt-2 text-[14px] text-white/80">
                  Scoring your assessment…
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {phase === "result" && result && (
        <div className="mx-auto max-w-[860px] px-6 py-16 sm:px-8 lg:py-24">
          <p className={`${cinzel} text-sm uppercase tracking-[0.3em] text-[#8B7355]`}>
            Murivest
          </p>
          <div className="mt-4 h-px w-16 bg-[#C9A87C]/60" />

          <h1 className="seasons mt-10 text-4xl text-[#2C2C2C]">Assessment complete</h1>
          {result.timeExpired && (
            <p className="tnr mt-3 text-[14px] text-[#5A5A5A]">
              Your {TEST_MINUTES} minutes elapsed — the assessment was submitted automatically with the
              answers you had completed.
            </p>
          )}

          <div className="mt-10 border border-[#0B3D2E]/30 bg-[#0B3D2E]/5 p-6 sm:p-8">
            <Eyebrow>Check your email for your results</Eyebrow>
            <p className="tnr mt-3 text-[15px] leading-[1.9] text-[#2C2C2C]">
              {result.savedRemote ? (
                <>
                  Your application has been received and is now being reviewed by our HR team.
                  Your assessment results have been sent by email to{" "}
                  <span className="font-medium">
                    {typeof answers["q2"] === "string" && answers["q2"] ? String(answers["q2"]) : "your email address"}
                  </span>{" "}
                  — please check your email (including spam and promotions folders). Our HR team
                  will email you again within <span className="font-medium">24–48 hours</span>{" "}
                  with the outcome of your application and the next steps. Please await our
                  response — no further action is needed from you at this stage.
                </>
              ) : (
                <>
                  Your application has been recorded on this device, but we could not reach the
                  Murivest server to email your results automatically. Please use the download
                  option below and send your result file to the hiring team as instructed. Our HR
                  team will respond within <span className="font-medium">24–48 hours</span> of
                  receiving it.
                </>
              )}
            </p>
            <p className="tnr mt-4 border-t border-[#0B3D2E]/15 pt-4 text-[13px] text-[#5A5A5A]">
              Your reference is{" "}
              <span className="font-medium text-[#2C2C2C]">{result.reference}</span> — please quote
              it in any correspondence with us.
            </p>
          </div>

          {!result.savedRemote && (
            <div className="mt-8 border border-[#C9A87C]/60 bg-[#C9A87C]/10 p-6">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#2C2C2C]">
                Save your result
              </p>
              <p className="tnr mt-2 text-[14px] leading-[1.8] text-[#2C2C2C]">
                We could not reach the Murivest server automatically, so your results could not be
                emailed to you yet. Download your result file below — it opens in any phone or
                computer browser (and can be printed to PDF from inside it) — and send it to the
                hiring team as instructed.
              </p>
              <button
                type="button"
                onClick={downloadResult}
                className="mt-6 inline-flex items-center justify-center border border-[#0B3D2E] px-8 py-3 text-[11px] font-medium uppercase tracking-[0.2em] text-[#0B3D2E] transition-colors duration-300 hover:bg-[#0B3D2E] hover:text-[#F8F7F4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B7355]"
              >
                Download result (HTML — print to PDF)
              </button>
            </div>
          )}

          {result.duplicate && (
            <div className="mt-8 border border-[#C9A87C] bg-[#C9A87C]/10 p-6">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#2C2C2C]">
                Attempt already recorded
              </p>
              <p className="tnr mt-2 text-[14px] leading-[1.8] text-[#2C2C2C]">
                An attempt from this email, phone, network or device has already been submitted
                {result.submittedAt
                  ? ` on ${new Date(result.submittedAt).toLocaleString()}`
                  : ""}
                {result.reference ? ` (reference ${result.reference})` : ""}. Murivest allows one
                attempt per candidate, so this submission was not recorded a second time. Please
                check your email for your result — HR will respond within 24–48 hours.
              </p>
            </div>
          )}

          {(result.violations ?? []).length > 0 && (
            <div className="mt-8 border border-red-300 bg-red-50 p-5">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-red-700">
                Examination rule violation recorded
              </p>
              <p className="tnr mt-2 text-[14px] leading-[1.8] text-red-700">
                Your attempt was submitted automatically after a prohibited action was detected (
                {(result.violations ?? []).map((v) => v.type.replace(/_/g, " ")).join(", ")}). This was
                your only attempt and cannot be reopened.
              </p>
            </div>
          )}

          <p className="tnr mt-6 text-[13px] text-[#5A5A5A]">
            One attempt only — this assessment cannot be restarted or reopened.
          </p>

          <p className="tnr mt-10 text-[13px] leading-[1.8] text-[#5A5A5A]">
            What happens next: your application is being reviewed by the Murivest HR team against
            your screening answers and your assessment result, which has been emailed to you.
            Please await our email within 24–48 hours with the outcome and next steps.
            Shortlisted candidates are invited to a conversation about the two outcomes this role
            owns — consistent organic traffic from property and article publishing, and booked
            site appointments through quick client responses.
          </p>
        </div>
      )}

      {phase === "blocked" && blockedInfo && (
        <div className="mx-auto max-w-[860px] px-6 py-16 sm:px-8 lg:py-24">
          <p className={`${cinzel} text-sm uppercase tracking-[0.3em] text-[#8B7355]`}>
            Murivest
          </p>
          <div className="mt-4 h-px w-16 bg-[#C9A87C]/60" />
          <h1 className="seasons mt-10 text-4xl text-[#2C2C2C]">Attempt already recorded</h1>
          <div className="mt-8 border border-[#C9A87C] bg-[#C9A87C]/10 p-6 sm:p-8">
            <p className="tnr text-[15px] leading-[1.9] text-[#2C2C2C]">
              This assessment was already completed from this{" "}
              {blockedInfo.reason === "network"
                ? "network (IP address)"
                : blockedInfo.reason === "email"
                  ? "email address"
                  : blockedInfo.reason === "phone"
                    ? "phone number"
                    : "device"}
              {blockedInfo.submittedAt
                ? ` on ${new Date(blockedInfo.submittedAt).toLocaleString()}`
                : ""}
              {blockedInfo.reference ? ` (reference ${blockedInfo.reference})` : ""}. Murivest
              allows <span className="font-medium">one attempt per candidate</span> — this attempt
              cannot be retaken or reopened. Please check your email for your result; our HR team
              will respond within 24–48 hours.
            </p>
            <p className="tnr mt-4 border-t border-[#C9A87C]/40 pt-4 text-[13px] text-[#5A5A5A]">
              If you believe this is a mistake — for example a shared household or office network —
              please contact Murivest HR with your reference and they will review it.
            </p>
          </div>
        </div>
      )}

      <footer className="border-t border-[#E5E2DC] py-8">
        <p className="mx-auto max-w-[1100px] px-6 text-center text-[10px] uppercase tracking-[0.25em] text-[#5A5A5A]">
          © {new Date().getFullYear()} Murivest Group Ltd · Confidential candidate assessment ·
          Do not distribute without authorisation
        </p>
      </footer>
    </main>
  );
}
