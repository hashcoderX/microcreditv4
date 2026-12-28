'use client';

import { FormEvent, KeyboardEvent, ReactNode, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import axios from 'axios';
import { Check, ChevronLeft, ChevronRight, Copy, Headset, MessageSquarePlus, ShieldCheck } from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';

/*
 * Saara AI – the system assistant.
 * Privacy: the server removes customer / employee names, NIC, phone and email before anything
 * is sent to the AI provider (see AiAssistantController). This page only shows the answer.
 */

type ModeKey = 'help' | 'document' | 'graph' | 'detail_finder';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  mode: ModeKey;
  content: string;
  timestamp: string;
};

const CHAT_STORAGE_KEY = 'saara_ai_chat_v1';
const MAX_SAVED_MESSAGES = 40;

const MODES: Array<{ key: ModeKey; label: string; placeholder: string }> = [
  { key: 'help', label: 'Help', placeholder: 'Type your request…' },
  { key: 'document', label: 'Document', placeholder: 'Describe the SOP, memo or instruction document you need…' },
  { key: 'graph', label: 'Graph', placeholder: 'Describe the process you want as a flow graph…' },
  { key: 'detail_finder', label: 'Detail Finder', placeholder: 'Paste or describe the case to check for risks and missing details…' },
];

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
];

const modeLabel = (mode: ModeKey) => MODES.find((item) => item.key === mode)?.label ?? 'Help';

function readSavedMessages(): ChatMessage[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHAT_STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? (parsed as ChatMessage[]).slice(-MAX_SAVED_MESSAGES) : [];
  } catch {
    return [];
  }
}

/* ---------- Answer rendering (no raw HTML from the AI is ever inserted) ---------- */

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  // **bold** and `code`
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={key} className="rounded bg-white/10 px-1 py-0.5 font-mono text-[12px] text-emerald-300">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

function MarkdownText({ text, idPrefix }: { text: string; idPrefix: string }) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushList = () => {
    if (!list) return;
    const ListTag = list.ordered ? 'ol' : 'ul';
    const listIndex = blocks.length;
    blocks.push(
      <ListTag
        key={`${idPrefix}-list-${listIndex}`}
        className={`ml-5 space-y-1 ${list.ordered ? 'list-decimal' : 'list-disc'} marker:text-neutral-500`}
      >
        {list.items.map((item, index) => (
          <li key={index}>{renderInline(item, `${idPrefix}-li-${listIndex}-${index}`)}</li>
        ))}
      </ListTag>
    );
    list = null;
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const heading = line.match(/^(#{1,4})\s+(.*)$/);

    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push((bullet?.[1] ?? numbered?.[1] ?? '').trim());
      return;
    }

    flushList();
    if (heading) {
      const level = heading[1].length;
      const className =
        level === 1
          ? 'text-lg font-bold text-white'
          : level === 2
            ? 'text-base font-bold text-white'
            : 'text-sm font-semibold text-white';
      blocks.push(
        <p key={`${idPrefix}-h-${index}`} className={`${className} pt-1`}>
          {renderInline(heading[2], `${idPrefix}-h-${index}`)}
        </p>
      );
      return;
    }
    if (line.trim() === '') return;
    if (/^-{3,}$/.test(line.trim())) {
      blocks.push(<hr key={`${idPrefix}-hr-${index}`} className="border-neutral-800" />);
      return;
    }
    blocks.push(<p key={`${idPrefix}-p-${index}`}>{renderInline(line, `${idPrefix}-p-${index}`)}</p>);
  });
  flushList();

  return <div className="space-y-2">{blocks}</div>;
}

let mermaidReady: Promise<typeof import('mermaid').default> | null = null;
function loadMermaid() {
  if (!mermaidReady) {
    mermaidReady = import('mermaid').then((module) => {
      const mermaid = module.default;
      // "strict" stops scripts and links inside the graph text.
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'dark' });
      return mermaid;
    });
  }
  return mermaidReady;
}

let mermaidCounter = 0;

function MermaidPreview({ code }: { code: string }) {
  const [svg, setSvg] = useState('');
  const [failed, setFailed] = useState(false);
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    let active = true;
    mermaidCounter += 1;
    const renderId = `saara-graph-${mermaidCounter}`;
    loadMermaid()
      .then((mermaid) => mermaid.render(renderId, code))
      .then((result) => {
        if (active) setSvg(result.svg);
      })
      .catch(() => {
        if (active) setFailed(true);
        // Mermaid leaves a broken element behind on errors.
        document.getElementById(`d${renderId}`)?.remove();
      });
    return () => {
      active = false;
    };
  }, [code]);

  return (
    <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950">
      <div className="flex items-center justify-between border-b border-neutral-800 px-3 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Graph preview</span>
        <button
          type="button"
          onClick={() => setShowCode((value) => !value)}
          className="text-[11px] font-medium text-neutral-400 hover:text-white"
        >
          {showCode ? 'Hide code' : 'Show code'}
        </button>
      </div>
      {failed ? (
        <p className="px-3 py-3 text-xs text-amber-300">This graph could not be drawn. The Mermaid code is shown below.</p>
      ) : svg ? (
        // SVG made by Mermaid in strict security mode (it removes scripts and event handlers).
        <div className="overflow-x-auto p-4 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <p className="px-3 py-3 text-xs text-neutral-500">Drawing graph…</p>
      )}
      {(showCode || failed) && (
        <pre className="overflow-x-auto border-t border-neutral-800 p-3 font-mono text-[12px] leading-relaxed text-neutral-300">{code}</pre>
      )}
    </div>
  );
}

function AnswerContent({ content, id }: { content: string; id: string }) {
  // Split on fenced code blocks: ```lang\n...\n```
  const segments = content.split(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g);
  const nodes: ReactNode[] = [];
  for (let index = 0; index < segments.length; index += 3) {
    const text = segments[index];
    if (text && text.trim()) nodes.push(<MarkdownText key={`${id}-t-${index}`} text={text} idPrefix={`${id}-${index}`} />);
    const language = segments[index + 1];
    const code = segments[index + 2];
    if (code !== undefined) {
      if (language.toLowerCase() === 'mermaid') {
        nodes.push(<MermaidPreview key={`${id}-m-${index}`} code={code.trim()} />);
      } else {
        nodes.push(
          <pre
            key={`${id}-c-${index}`}
            className="overflow-x-auto rounded-xl border border-neutral-800 bg-neutral-950 p-3 font-mono text-[12px] leading-relaxed text-neutral-300"
          >
            {code}
          </pre>
        );
      }
    }
  }
  return <div className="space-y-3">{nodes}</div>;
}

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
  const endRef = useRef<HTMLDivElement>(null);

  // Load the saved chat once (this browser only).
  useEffect(() => {
    const saved = readSavedMessages();
    // Set after the saved chat is in state, so the save effect never overwrites it with [].
    Promise.resolve().then(() => {
      if (saved.length > 0) setMessages(saved);
      loadedRef.current = true;
    });
  }, []);

  useEffect(() => {
    if (!loadedRef.current) return;
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-MAX_SAVED_MESSAGES)));
    } catch {
      // Storage full or blocked: the chat still works for this visit.
    }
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
      const response = await axios.post(
        `${apiBase}/ai/assistant/chat`,
        { message: trimmed, skill: mode },
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
      );
      const answer = String(response?.data?.answer || '').trim();
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          mode,
          content: answer || 'No answer returned.',
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err: unknown) {
      const backendMessage =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Saara AI could not answer. Please try again.';
      setError(backendMessage);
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
            <div className="flex items-center gap-2">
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
