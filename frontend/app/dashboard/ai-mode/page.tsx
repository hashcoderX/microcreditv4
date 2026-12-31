'use client';

import { FormEvent, KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import {
  BadgeCheck,
  Bot,
  Building2,
  Calculator,
  Crown,
  Headphones,
  LifeBuoy,
  Send,
  ServerCog,
  ShieldAlert,
  Sparkles,
  Target,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';
import {
  AnswerContent,
  aiModeReturnPath,
  askSaara,
  readAgentChoice,
  readSavedMessages,
  saveAgentChoice,
  saveMessages,
  useSaaraAgent,
  type SaaraAgentOption,
} from '@/app/components/saara/saaraChat';

/*
 * AI Mode – a black full-screen view of Saara and its specialist agents (aiagents/ folder).
 * Saara is the core in the middle. Each agent is a node around it. While you type, the agent
 * that would answer lights up (GET ai/assistant/route, no AI call). Asking sends the question
 * through the normal Saara chat, so privacy and data rules are the same as the chat:
 * a specialist gives its skills, but only the data the user's own role may see.
 */

const LOOK: Record<string, { color: string; Icon: LucideIcon }> = {
  admin: { color: '#94a3b8', Icon: ServerCog },
  executive: { color: '#fbbf24', Icon: Crown },
  'risk-audit': { color: '#f87171', Icon: ShieldAlert },
  'branch-manager': { color: '#38bdf8', Icon: Building2 },
  accounts: { color: '#34d399', Icon: Calculator },
  credit: { color: '#a78bfa', Icon: BadgeCheck },
  recovery: { color: '#fb923c', Icon: Target },
  hr: { color: '#f472b6', Icon: Users },
  'customer-service': { color: '#2dd4bf', Icon: Headphones },
  general: { color: '#a3e635', Icon: LifeBuoy },
};
const lookFor = (key: string) => LOOK[key] ?? { color: '#60a5fa', Icon: Bot };

const DATA_LABEL: Record<string, string> = {
  company: 'Company',
  microfinance: 'Loans',
  customers: 'Customers',
  accounting: 'Accounting',
  hr: 'HR',
};

// Drawing area (SVG units).
const W = 1000;
const H = 640;
const CX = W / 2;
const CY = H / 2;
const RX = 390;
const RY = 238;

/** Fixed star positions (same on server and browser, so no hydration difference). */
const STARS = Array.from({ length: 90 }, (_, i) => {
  const a = Math.sin(i * 12.9898) * 43758.5453;
  const b = Math.sin(i * 78.233) * 12345.6789;
  const c = Math.sin(i * 3.7) * 9999.1;
  return { x: (a - Math.floor(a)) * W, y: (b - Math.floor(b)) * H, r: 0.5 + (c - Math.floor(c)) * 1.3, d: (i % 7) * 0.6 };
});

/** True when the user asked the system for less motion. */
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => false
  );
}

type Answer = { question: string; answer: string; agentName: string; routed: boolean };

export default function AiModePage() {
  const router = useRouter();
  const apiBase = getApiBaseUrl();
  const { agent: home, agents } = useSaaraAgent(apiBase);
  const reducedMotion = useReducedMotion();

  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [choice, setChoice] = useState('auto');
  const [question, setQuestion] = useState('');
  const [preview, setPreview] = useState<{ key: string; routed: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Saved agent choice (shared with the Saara chat).
  useEffect(() => {
    const saved = readAgentChoice();
    Promise.resolve().then(() => setChoice(saved));
  }, []);

  // Back to the page AI Mode was opened from.
  const exitAiMode = () => router.push(aiModeReturnPath());

  // Esc leaves AI Mode.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') router.push(aiModeReturnPath());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  // Live routing preview while typing (debounced; no AI call).
  useEffect(() => {
    const text = question.trim();
    if (text.length < 3) return;
    const token = localStorage.getItem('token');
    if (!token) return;
    let active = true;
    const timer = window.setTimeout(() => {
      axios
        .get(`${apiBase}/ai/assistant/route`, {
          params: { message: text, agent: choice },
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        })
        .then((res) => {
          if (active && res.data?.agent?.key) setPreview({ key: String(res.data.agent.key), routed: Boolean(res.data.routed) });
        })
        .catch(() => {
          /* the preview is only a hint */
        });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [apiBase, question, choice]);

  // Node positions on an ellipse around Saara, starting at the top.
  const nodes = useMemo(
    () =>
      agents.map((item, index) => {
        const angle = -Math.PI / 2 + (index * 2 * Math.PI) / Math.max(agents.length, 1);
        return { ...item, x: CX + RX * Math.cos(angle), y: CY + RY * Math.sin(angle), ...lookFor(item.key) };
      }),
    [agents]
  );

  const homeKey = home?.key ?? '';
  const pinned = choice !== 'auto' && agents.some((item) => item.key === choice) ? choice : null;
  const liveKey = question.trim().length >= 3 ? preview?.key ?? null : null;
  const activeKey = liveKey ?? pinned;
  const panelKey = hoverKey ?? selectedKey ?? activeKey ?? homeKey;
  const panelAgent: SaaraAgentOption | undefined = agents.find((item) => item.key === panelKey);
  const activeAgent = agents.find((item) => item.key === activeKey);

  const pick = (key: string) => {
    setSelectedKey(key);
  };

  const pinChoice = (value: string) => {
    setChoice(value);
    saveAgentChoice(value);
    setPreview(null);
  };

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    const text = question.trim();
    if (!text || loading) return;
    setLoading(true);
    setError(null);
    try {
      const result = await askSaara(apiBase, text, 'help', choice);
      setAnswer({ question: text, answer: result.answer, agentName: result.agentName, routed: result.agentRouted });
      // Keep it in the normal Saara chat too (this browser only).
      const now = Date.now();
      saveMessages([
        ...readSavedMessages(),
        { id: `u-${now}`, role: 'user', mode: 'help', content: text, timestamp: new Date(now).toISOString() },
        {
          id: `a-${now}`,
          role: 'assistant',
          mode: 'help',
          content: result.answer,
          timestamp: new Date().toISOString(),
          agentName: result.agentName,
          agentRouted: result.agentRouted,
        },
      ]);
      setQuestion('');
      setPreview(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Saara AI could not answer. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const onInputKey = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  const panelLook = lookFor(panelKey);
  const PanelIcon = panelLook.Icon;

  return (
    <div className="ai-mode fixed inset-0 z-[10050] flex flex-col overflow-hidden bg-black text-neutral-200" role="dialog" aria-modal="true" aria-label="AI Mode">
      {/* Top bar */}
      <header className="relative z-10 flex flex-wrap items-center gap-4 border-b border-white/10 px-5 py-3">
        <div className="flex items-center gap-3">
          <Sparkles className="h-5 w-5 text-emerald-400" aria-hidden="true" />
          <span className="ai-pixel text-xl">AI MODE</span>
          <span className="hidden text-xs text-neutral-500 sm:inline">Saara and {agents.length || 'its'} specialist agents</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {home && home.key !== 'saara' && (
            <span className="hidden items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs md:inline-flex">
              <span className="text-neutral-500">Your agent</span>
              <span className="font-semibold" style={{ color: lookFor(home.key).color }}>
                {home.name}
              </span>
            </span>
          )}
          {home && home.data.length > 0 && (
            <span className="hidden items-center gap-1 lg:inline-flex" title="Every agent gets only this data for you">
              <span className="mr-1 text-[11px] text-neutral-500">Your data</span>
              {home.data.map((section) => (
                <span key={section} className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-neutral-300">
                  {DATA_LABEL[section] ?? section}
                </span>
              ))}
            </span>
          )}
          <button
            type="button"
            role="switch"
            aria-checked="true"
            onClick={exitAiMode}
            title="Turn off AI Mode (Esc)"
            className="inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-500/10 py-1 pl-3 pr-1 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
          >
            AI Mode
            <span className="relative inline-flex h-5 w-9 items-center rounded-full bg-emerald-500">
              <span className="absolute right-0.5 h-4 w-4 rounded-full bg-black" />
            </span>
          </button>
          <button
            type="button"
            onClick={exitAiMode}
            aria-label="Close AI Mode"
            className="rounded-lg p-1.5 text-neutral-500 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      <div className="relative z-10 grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* Agent network */}
        <section className="relative flex min-h-0 flex-col">
          <div className="relative min-h-[320px] flex-1">
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" className="absolute inset-0 h-full w-full" role="img" aria-label="Saara and its agents">
              <defs>
                <radialGradient id="ai-core" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#6ee7b7" stopOpacity="0.95" />
                  <stop offset="45%" stopColor="#10b981" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#022c22" stopOpacity="0" />
                </radialGradient>
                <filter id="ai-glow" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="8" />
                </filter>
              </defs>

              {/* Stars */}
              {STARS.map((star, index) => (
                <circle
                  key={index}
                  cx={star.x}
                  cy={star.y}
                  r={star.r}
                  fill="#e5e7eb"
                  className={reducedMotion ? 'opacity-30' : 'ai-twinkle'}
                  style={{ animationDelay: `${star.d}s` }}
                />
              ))}

              {/* Orbit */}
              <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="none" stroke="#ffffff" strokeOpacity="0.07" strokeDasharray="2 8" />

              {/* Links from Saara to each agent */}
              {nodes.map((node, index) => {
                const on = node.key === activeKey || node.key === hoverKey || node.key === selectedKey;
                return (
                  <g key={`link-${node.key}`}>
                    <line
                      x1={CX}
                      y1={CY}
                      x2={node.x}
                      y2={node.y}
                      stroke={node.color}
                      strokeOpacity={on ? 0.95 : 0.18}
                      strokeWidth={on ? 2.5 : 1}
                      strokeDasharray={on ? '7 9' : undefined}
                      className={on && !reducedMotion ? 'ai-beam' : undefined}
                    />
                    {!reducedMotion && (
                      <circle r={on ? 4 : 2} fill={node.color} opacity={on ? 1 : 0.55}>
                        <animateMotion
                          dur={on ? '1.1s' : `${4 + (index % 4)}s`}
                          begin={`${(index * 0.37) % 3}s`}
                          repeatCount="indefinite"
                          path={`M${CX},${CY} L${node.x},${node.y}`}
                        />
                      </circle>
                    )}
                  </g>
                );
              })}

              {/* Saara core */}
              <circle cx={CX} cy={CY} r={110} fill="url(#ai-core)" className={reducedMotion ? undefined : 'ai-breathe'} />
              <circle cx={CX} cy={CY} r={78} fill="none" stroke="#34d399" strokeOpacity="0.5" strokeDasharray="3 7" className={reducedMotion ? undefined : 'ai-spin'} />
              <circle cx={CX} cy={CY} r={92} fill="none" stroke="#34d399" strokeOpacity="0.25" strokeDasharray="40 14" className={reducedMotion ? undefined : 'ai-spin-back'} />
              <circle cx={CX} cy={CY} r={54} fill="#020617" stroke="#34d399" strokeWidth="1.5" />
              <text x={CX} y={CY - 4} textAnchor="middle" className="ai-core-text" fill="#6ee7b7">
                SAARA
              </text>
              <text x={CX} y={CY + 16} textAnchor="middle" fill="#9ca3af" fontSize="11">
                {loading ? 'thinking…' : activeAgent ? (pinned && !liveKey ? 'pinned to' : 'routing to') : 'auto routing'}
              </text>
              {activeAgent && (
                <text
                  x={CX}
                  y={CY + 136}
                  textAnchor="middle"
                  fill={lookFor(activeAgent.key).color}
                  fontSize="15"
                  fontWeight="700"
                  stroke="#000000"
                  strokeWidth="5"
                  paintOrder="stroke"
                >
                  {activeAgent.name.replace(/ Agent$/, '')}
                </text>
              )}

              {/* Agent nodes */}
              {nodes.map((node) => {
                const on = node.key === activeKey;
                const focus = node.key === hoverKey || node.key === selectedKey;
                const isHome = node.key === homeKey;
                const { Icon } = node;
                const label = node.name.replace(/ Agent$/, '');
                return (
                  <g
                    key={node.key}
                    role="button"
                    tabIndex={0}
                    aria-label={`${node.name}${isHome ? ' (your role)' : ''}`}
                    className="cursor-pointer outline-none"
                    onMouseEnter={() => setHoverKey(node.key)}
                    onMouseLeave={() => setHoverKey(null)}
                    onFocus={() => setHoverKey(node.key)}
                    onBlur={() => setHoverKey(null)}
                    onClick={() => pick(node.key)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        pick(node.key);
                      }
                    }}
                  >
                    <circle cx={node.x} cy={node.y} r={on || focus ? 44 : 34} fill={node.color} opacity={on ? 0.45 : focus ? 0.3 : 0.12} filter="url(#ai-glow)" />
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={30}
                      fill="#050505"
                      stroke={node.color}
                      strokeWidth={on || focus ? 2.5 : 1.25}
                      className={on && !reducedMotion ? 'ai-pulse' : undefined}
                    />
                    {isHome && (
                      <circle cx={node.x} cy={node.y} r={37} fill="none" stroke={node.color} strokeOpacity="0.8" strokeDasharray="2 4" />
                    )}
                    <Icon x={node.x - 13} y={node.y - 13} width={26} height={26} color={node.color} strokeWidth={1.8} aria-hidden="true" />
                    <text x={node.x} y={node.y + 52} textAnchor="middle" fill={on || focus ? '#ffffff' : '#d4d4d4'} fontSize="13" fontWeight={on || focus ? 700 : 500}>
                      {label}
                    </text>
                    {isHome && (
                      <text x={node.x} y={node.y + 68} textAnchor="middle" fill={node.color} fontSize="10" fontWeight="700" letterSpacing="1.5">
                        YOUR ROLE
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            {agents.length === 0 && (
              <p className="absolute inset-x-0 bottom-6 text-center text-sm text-neutral-500">Loading agents…</p>
            )}
          </div>

          {/* Ask bar */}
          <form onSubmit={send} className="relative z-10 border-t border-white/10 bg-black/70 px-5 py-4 backdrop-blur">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="text-neutral-500">Who answers:</span>
              <button
                type="button"
                onClick={() => pinChoice('auto')}
                className={`rounded-full border px-2.5 py-0.5 font-semibold transition ${
                  pinned ? 'border-white/10 text-neutral-400 hover:text-white' : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                }`}
              >
                Auto: best specialist
              </button>
              {pinned && (
                <span className="rounded-full border px-2.5 py-0.5 font-semibold" style={{ borderColor: lookFor(pinned).color, color: lookFor(pinned).color }}>
                  Pinned: {agents.find((item) => item.key === pinned)?.name}
                </span>
              )}
              {liveKey && activeAgent && (
                <span className="text-neutral-400">
                  {preview?.routed ? 'Specialist for this question: ' : 'Answers: '}
                  <span className="font-semibold" style={{ color: lookFor(activeAgent.key).color }}>
                    {activeAgent.name}
                  </span>
                </span>
              )}
            </div>
            {error && <p className="mb-2 rounded-lg border border-rose-900/60 bg-rose-950/40 px-3 py-1.5 text-xs text-rose-300">{error}</p>}
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={question}
                onChange={(event) => {
                  setQuestion(event.target.value);
                  if (event.target.value.trim().length < 3) setPreview(null);
                }}
                onKeyDown={onInputKey}
                rows={2}
                maxLength={2000}
                placeholder="Ask anything. Watch which agent lights up… (Enter to send)"
                className="min-h-[52px] flex-1 resize-none rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-white placeholder:text-neutral-600 focus:border-emerald-500/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!question.trim() || loading}
                className="inline-flex h-[52px] items-center gap-2 rounded-xl bg-emerald-500 px-5 text-sm font-semibold text-black transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-neutral-800 disabled:text-neutral-500"
              >
                <Send className="h-4 w-4" />
                {loading ? 'Asking…' : 'Ask'}
              </button>
            </div>
          </form>
        </section>

        {/* Details panel */}
        <aside className="ai-scroll min-h-0 overflow-y-auto border-t border-white/10 bg-white/[0.02] lg:border-l lg:border-t-0">
          {answer && (
            <div className="border-b border-white/10 px-5 py-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  Answer{answer.agentName ? ` · ${answer.agentName}` : ''}
                </p>
                <button type="button" onClick={() => setAnswer(null)} className="text-[11px] text-neutral-500 hover:text-white">
                  Clear
                </button>
              </div>
              <p className="mb-3 rounded-lg bg-white/5 px-3 py-2 text-xs text-neutral-400">{answer.question}</p>
              <div className="text-sm leading-relaxed text-neutral-300">
                <AnswerContent content={answer.answer} id="ai-mode-answer" />
              </div>
              <p className="mt-3 text-[10px] text-neutral-600">Also saved in your Saara chat.</p>
            </div>
          )}

          {panelAgent ? (
            <div className="px-5 py-5">
              <div className="flex items-center gap-3">
                <span
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border"
                  style={{ borderColor: panelLook.color, boxShadow: `0 0 24px -6px ${panelLook.color}` }}
                >
                  <PanelIcon className="h-5 w-5" style={{ color: panelLook.color }} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-white">{panelAgent.name}</h2>
                  <p className="text-[11px] text-neutral-500">
                    {panelAgent.key === homeKey ? 'Your role agent' : 'Specialist agent'}
                    {panelAgent.key === activeKey && ' · active now'}
                  </p>
                </div>
              </div>
              {panelAgent.summary && <p className="mt-3 text-sm leading-relaxed text-neutral-300">{panelAgent.summary}</p>}

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    pinChoice(panelAgent.key);
                    inputRef.current?.focus();
                  }}
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-black transition hover:opacity-90"
                  style={{ backgroundColor: panelLook.color }}
                >
                  {pinned === panelAgent.key ? 'Pinned' : 'Ask this agent'}
                </button>
                {pinned && (
                  <button
                    type="button"
                    onClick={() => pinChoice('auto')}
                    className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-semibold text-neutral-300 transition hover:text-white"
                  >
                    Back to Auto
                  </button>
                )}
              </div>

              {(panelAgent.topics?.length ?? 0) > 0 && (
                <div className="mt-5">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">Knows about</h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {panelAgent.topics?.map((topic) => (
                      <span key={topic} className="rounded-full border px-2 py-0.5 text-[11px]" style={{ borderColor: `${panelLook.color}55`, color: panelLook.color }}>
                        {topic}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {(panelAgent.examples?.length ?? 0) > 0 && (
                <div className="mt-5">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">Try asking</h3>
                  <ul className="mt-2 space-y-1.5">
                    {panelAgent.examples?.map((example) => (
                      <li key={example}>
                        <button
                          type="button"
                          onClick={() => {
                            setQuestion(example);
                            inputRef.current?.focus();
                          }}
                          className="w-full rounded-lg border border-white/10 px-3 py-2 text-left text-xs text-neutral-300 transition hover:border-white/25 hover:text-white"
                        >
                          {example}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(panelAgent.roles?.length ?? 0) > 0 && (
                <div className="mt-5">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">Main agent for</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-neutral-400">{panelAgent.roles?.join(' · ')}</p>
                </div>
              )}

              <p className="mt-6 rounded-lg border border-white/10 px-3 py-2 text-[11px] leading-relaxed text-neutral-500">
                Every agent gives its skills, but only gets the data your own role may see. Names, NIC, phone numbers and emails are never sent to the AI.
              </p>
            </div>
          ) : (
            <p className="px-5 py-6 text-sm text-neutral-500">Point at an agent to see its skills.</p>
          )}
        </aside>
      </div>

      <style jsx global>{`
        /* The WhatsApp button (root layout) sits above the page layer: hide it in AI Mode. */
        body:has(.ai-mode) a[aria-label="Chat on WhatsApp"] {
          display: none;
        }
        .ai-mode .ai-pixel {
          font-family: ui-monospace, 'Cascadia Mono', Consolas, 'Courier New', monospace;
          font-weight: 800;
          letter-spacing: 0.18em;
          color: #34d399;
          -webkit-mask-image: radial-gradient(circle, #000 58%, transparent 62%);
          mask-image: radial-gradient(circle, #000 58%, transparent 62%);
          -webkit-mask-size: 3px 3px;
          mask-size: 3px 3px;
        }
        .ai-mode .ai-core-text {
          font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
          font-size: 18px;
          font-weight: 800;
          letter-spacing: 4px;
        }
        .ai-mode .ai-scroll {
          scrollbar-width: thin;
          scrollbar-color: #3f3f46 transparent;
        }
        .ai-mode .ai-twinkle {
          animation: ai-twinkle 3.2s ease-in-out infinite;
        }
        .ai-mode .ai-beam {
          animation: ai-beam 0.9s linear infinite;
        }
        .ai-mode .ai-spin,
        .ai-mode .ai-spin-back,
        .ai-mode .ai-breathe,
        .ai-mode .ai-pulse {
          transform-box: fill-box;
          transform-origin: center;
        }
        .ai-mode .ai-spin {
          animation: ai-spin 24s linear infinite;
        }
        .ai-mode .ai-spin-back {
          animation: ai-spin 36s linear infinite reverse;
        }
        .ai-mode .ai-breathe {
          animation: ai-breathe 4s ease-in-out infinite;
        }
        .ai-mode .ai-pulse {
          animation: ai-breathe 1.4s ease-in-out infinite;
        }
        @keyframes ai-twinkle {
          0%,
          100% {
            opacity: 0.15;
          }
          50% {
            opacity: 0.8;
          }
        }
        @keyframes ai-beam {
          to {
            stroke-dashoffset: -32;
          }
        }
        @keyframes ai-spin {
          to {
            transform: rotate(360deg);
          }
        }
        @keyframes ai-breathe {
          0%,
          100% {
            transform: scale(1);
          }
          50% {
            transform: scale(1.06);
          }
        }
      `}</style>
    </div>
  );
}
