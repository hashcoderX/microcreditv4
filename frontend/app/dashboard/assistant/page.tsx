'use client';

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronLeft, ChevronRight, Copy, Headset, MessageSquarePlus, ShieldCheck } from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';
import {
  AgentPicker,
  AnswerContent,
  MODES,
  askSaara,
  modeLabel,
  readAgentChoice,
  readSavedMessages,
  saveAgentChoice,
  saveMessages,
  useSaaraAgent,
  type ChatMessage,
  type ModeKey,
} from '@/app/components/saara/saaraChat';

/*
 * Saara AI – the system assistant.
 * Privacy: the server removes customer / employee names, NIC, phone and email before anything
 * is sent to the AI provider (see AiAssistantController). This page only shows the answer.
 */

const QUICK_STARTERS: Array<{ title: string; mode: ModeKey; description: string; prompt: string }> = [
  {
    title: 'Arrears Follow-up',
    mode: 'help',
    description: 'Steps to follow up late microfinance loans and record the collection.',
    prompt: 'Give me clear steps to follow up customers who are late on daily microfinance loan payments, and how to record the collection in the system.',
  },
  {
    title: 'Document Making',
    mode: 'document',
    description: 'Generate SOP, memo, or user instruction documents.',
    prompt: 'Write an SOP for field officers on collecting daily loan payments, giving receipts, and handing over cash to the branch at the end of the day.',
  },
  {
    title: 'Graph Previewing',
    mode: 'graph',
    description: 'Generate a process flow graph (Mermaid) from your scenario.',
    prompt: 'Make a process flow graph for a microfinance loan: request, approval, disbursement, daily collection, arrears follow-up, and settlement.',
  },
  {
    title: 'Find Details',
    mode: 'detail_finder',
    description: 'Extract risks, missing checks, and key details from user questions.',
    prompt: 'A customer wants a second loan while the first loan still has arrears. Find the key details, risks, missing checks and next actions.',
  },
  {
    title: 'Database Map',
    mode: 'database',
    description: 'Explain tables, columns and links, with an ER diagram.',
    prompt: 'Show how microfinance loans, collections, customers, centers and groups are linked, with an ER diagram and the key columns.',
  },
];

/* ---------- Page ---------- */

export default function SaaraAiPage() {
  const apiBase = getApiBaseUrl();
  const [mode, setMode] = useState<ModeKey>('help');
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [copiedId, setCopiedId] = useState('');
  const loadedRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { agent, agents } = useSaaraAgent(apiBase);
  const showAgent = agent && agent.key !== 'saara';
  // Who answers: "auto" (Saara picks the best specialist) or one agent. Data access never changes.
  const [agentChoice, setAgentChoice] = useState('auto');
  const endRef = useRef<HTMLDivElement>(null);

  // Load the saved chat once (this browser only).
  useEffect(() => {
    const saved = readSavedMessages();
    // Set after the saved chat is in state, so the save effect never overwrites it with [].
    const savedChoice = readAgentChoice();
    Promise.resolve().then(() => {
      if (saved.length > 0) setMessages(saved);
      setAgentChoice(savedChoice);
      loadedRef.current = true;
    });
  }, []);

  useEffect(() => {
    if (!loadedRef.current) return;
    saveMessages(messages);
  }, [messages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  const canSend = question.trim().length > 0 && !loading;
  const activeMode = MODES.find((item) => item.key === mode) ?? MODES[0];

  const sendMessage = async (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || loading) return;

    const token = localStorage.getItem('token');
    if (!token) {
      setError('Not authenticated. Please login first.');
      return;
    }

    const userMessage: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      mode,
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMessage]);
    setQuestion('');
    setError(null);
    setLoading(true);

    try {
      const result = await askSaara(apiBase, trimmed, mode, agentChoice);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          mode,
          content: result.answer,
          timestamp: new Date().toISOString(),
          agentName: result.agentName,
          agentRouted: result.agentRouted,
        },
      ]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Saara AI could not answer. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void sendMessage();
    }
  };

  const applyStarter = (starter: (typeof QUICK_STARTERS)[number]) => {
    setMode(starter.mode);
    setQuestion(starter.prompt);
    setError(null);
    textareaRef.current?.focus();
  };

  const copyAnswer = async (message: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopiedId(message.id);
      window.setTimeout(() => setCopiedId(''), 1500);
    } catch {
      setError('Could not copy. Please select the text and copy it.');
    }
  };

  const startNewChat = () => {
    setMessages([]);
    setQuestion('');
    setError(null);
  };

  return (
    <main className="min-h-screen bg-[#0b0b0b] px-4 py-6 text-neutral-200 sm:px-7 sm:py-8">
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-800 pb-6">
        <div className="flex items-center gap-4">
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white shadow-[0_0_0_1px_rgba(255,255,255,0.08)]">
            <Headset className="h-8 w-8 text-emerald-600" strokeWidth={1.75} />
            <span className="absolute right-1.5 top-2 h-2.5 w-3.5 rounded-[3px] bg-emerald-500" />
          </div>
          <div>
            <h1 className="flex flex-wrap items-baseline gap-x-3 text-[28px] font-semibold leading-tight text-white sm:text-[32px]">
              Work with
              <span className="saara-pixel" aria-label="Saara AI">
                SaaraAI
              </span>
            </h1>
            <p className="mt-1 text-sm text-neutral-400">
              Live AI support for document making, graph previewing, and finding operational details.
            </p>
            {showAgent && (
              <p className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-full border border-emerald-900 bg-emerald-950/40 px-3 py-1 text-xs text-emerald-300">
                <span className="font-semibold">{agent.name}</span>
                {agent.matched_role && <span className="text-emerald-500">for {agent.matched_role}</span>}
                {agent.summary && <span className="text-neutral-400">· {agent.summary}</span>}
              </p>
            )}
          </div>
        </div>
        <Link
          href="/dashboard"
          className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-neutral-300 transition hover:text-white"
        >
          <ChevronLeft className="h-4 w-4" />
          Dashboard
        </Link>
      </header>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* Ask Assistant */}
        <section className="flex min-h-[420px] flex-col rounded-2xl border border-neutral-800 bg-[#121212]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-6">
            <h2 className="text-base font-bold text-white">Ask Assistant</h2>
            <div className="flex flex-wrap items-center gap-2">
              <AgentPicker
                agents={agents}
                value={agentChoice}
                homeKey={agent?.key}
                onChange={(value) => {
                  setAgentChoice(value);
                  saveAgentChoice(value);
                }}
              />
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={startNewChat}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 px-3 py-1.5 text-xs font-medium text-neutral-400 transition hover:border-neutral-700 hover:text-white"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  New chat
                </button>
              )}
              <div role="tablist" aria-label="Assistant mode" className="flex rounded-xl border border-neutral-800 bg-[#0d0d0d] p-1">
                {MODES.map((item) => {
                  const active = item.key === mode;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMode(item.key)}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                        active ? 'bg-neutral-800 font-bold text-white shadow-sm' : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Conversation */}
          {(messages.length > 0 || loading) && (
            <div className="saara-scroll mx-6 mt-5 max-h-[55vh] space-y-4 overflow-y-auto pr-1">
              {messages.map((message) =>
                message.role === 'user' ? (
                  <div key={message.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-emerald-600/90 px-4 py-2.5 text-sm text-white">
                      <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
                      <p className="mt-1 text-right text-[10px] text-emerald-100/80">
                        {modeLabel(message.mode)} ·{' '}
                        {new Date(message.timestamp).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div key={message.id} className="flex justify-start">
                    <div className="w-full max-w-[92%] rounded-2xl rounded-bl-md border border-neutral-800 bg-[#171717] px-4 py-3 text-sm leading-relaxed text-neutral-300">
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                          Saara AI · {modeLabel(message.mode)}
                          {message.agentRouted && message.agentName && (
                            <span className="ml-1 normal-case tracking-normal text-sky-300" title="A specialist agent answered. Your data access stayed the same.">
                              · {message.agentName}
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyAnswer(message)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-500 hover:text-white"
                        >
                          {copiedId === message.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          {copiedId === message.id ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <AnswerContent content={message.content} id={message.id} />
                    </div>
                  </div>
                )
              )}
              {loading && (
                <div className="inline-flex items-center gap-2 rounded-2xl border border-neutral-800 bg-[#171717] px-4 py-3 text-sm text-neutral-400">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400 [animation-delay:120ms]" />
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-300 [animation-delay:240ms]" />
                  <span className="ml-1">Saara is thinking…</span>
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}

          <form onSubmit={sendMessage} className="mt-auto px-6 pb-6 pt-5">
            {error && (
              <div className="mb-3 rounded-xl border border-rose-900/60 bg-rose-950/40 px-3 py-2 text-sm text-rose-300">{error}</div>
            )}
            <textarea
              ref={textareaRef}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={handleKeyDown}
              rows={6}
              maxLength={2000}
              placeholder={activeMode.placeholder}
              className="w-full resize-y rounded-xl border border-neutral-800 bg-[#0d0d0d] px-4 py-3 text-sm text-neutral-100 placeholder:text-neutral-600 focus:border-neutral-600 focus:outline-none"
            />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs text-neutral-500">
                  Use Document for SOPs and Graph for process maps. Press Ctrl + Enter to send.
                </p>
                <p className="flex items-center gap-1 text-[11px] text-neutral-600">
                  <ShieldCheck className="h-3 w-3" />
                  Customer and staff names, NIC, phone and email are never sent to the AI.
                </p>
              </div>
              <button
                type="submit"
                disabled={!canSend}
                className="rounded-lg bg-neutral-200 px-5 py-2.5 text-sm font-semibold text-neutral-900 transition hover:bg-white disabled:cursor-not-allowed disabled:bg-neutral-700 disabled:text-neutral-400"
              >
                {loading ? 'Asking…' : 'Ask Assistant'}
              </button>
            </div>
          </form>
        </section>

        {/* Quick Starter */}
        <aside className="self-start overflow-hidden rounded-2xl border border-neutral-800 bg-[#121212]">
          <div className="border-b border-neutral-800 px-5 py-5">
            <h2 className="text-base font-bold text-white">Quick Starter</h2>
            <p className="mt-1 text-sm text-neutral-500">Pick a scenario to fill in the prompt.</p>
          </div>
          <ul className="divide-y divide-neutral-800">
            {QUICK_STARTERS.map((starter) => (
              <li key={starter.title}>
                <button
                  type="button"
                  onClick={() => applyStarter(starter)}
                  className="group flex w-full items-start gap-3 px-5 py-4 text-left transition hover:bg-white/[0.03]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm font-semibold text-white">{starter.title}</p>
                      <span className="shrink-0 text-xs text-neutral-500">{modeLabel(starter.mode)}</span>
                    </div>
                    <p className="mt-1 text-sm leading-snug text-neutral-400">{starter.description}</p>
                  </div>
                  <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-neutral-600 transition group-hover:translate-x-0.5 group-hover:text-neutral-300" />
                </button>
              </li>
            ))}
          </ul>
          {showAgent && agent.examples.length > 0 && (
            <div className="border-t border-neutral-800 px-5 py-4">
              <h3 className="text-sm font-bold text-white">For your role · {agent.name}</h3>
              <ul className="mt-2 space-y-1.5">
                {agent.examples.map((example) => (
                  <li key={example}>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('help');
                        setQuestion(example);
                        setError(null);
                        textareaRef.current?.focus();
                      }}
                      className="w-full rounded-lg border border-neutral-800 px-3 py-2 text-left text-sm text-neutral-300 transition hover:border-emerald-800 hover:text-white"
                    >
                      {example}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      <style jsx>{`
        /* Dot-matrix style brand name, drawn with CSS only (no web font download). */
        .saara-pixel {
          font-family: ui-monospace, 'Cascadia Mono', Consolas, 'Courier New', monospace;
          font-weight: 800;
          letter-spacing: 0.06em;
          color: #34d399;
          -webkit-mask-image: radial-gradient(circle, #000 58%, transparent 62%);
          mask-image: radial-gradient(circle, #000 58%, transparent 62%);
          -webkit-mask-size: 3px 3px;
          mask-size: 3px 3px;
        }
        .saara-scroll {
          scrollbar-width: thin;
          scrollbar-color: #3f3f46 transparent;
        }
      `}</style>
    </main>
  );
}
