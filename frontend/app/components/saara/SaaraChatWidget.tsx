'use client';

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Headset, Maximize2, MessageSquarePlus, ShieldCheck, X } from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';
import {
  AI_MODE_PATH,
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
} from './saaraChat';

/*
 * Floating Saara AI button (like the WhatsApp button) on every dashboard page.
 * It sits above everything and opens a chat panel on the left side of the screen.
 * The chat is the same one as the Saara AI page (saved in this browser only).
 */

const FULL_PAGE_PATH = '/dashboard/assistant';

export default function SaaraChatWidget() {
  const pathname = usePathname();
  const apiBase = getApiBaseUrl();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<ModeKey>('help');
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const loadedRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { agent, agents } = useSaaraAgent(apiBase);
  const showAgent = agent && agent.key !== 'saara';
  // Who answers: "auto" (Saara picks the best specialist) or one agent. Shared with the Saara AI page.
  const [agentChoice, setAgentChoice] = useState('auto');
  const endRef = useRef<HTMLDivElement>(null);

  // Save only after the saved chat was loaded, so an empty list never wipes it.
  useEffect(() => {
    if (!loadedRef.current) return;
    saveMessages(messages);
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, loading, open]);

  useEffect(() => {
    if (!open) return;
    textareaRef.current?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // The Saara AI page has its own full chat, and AI Mode has its own ask bar.
  if (pathname === FULL_PAGE_PATH || pathname === AI_MODE_PATH) return null;

  const openChat = () => {
    // Read the saved chat each time, so messages from the Saara AI page show here too.
    if (!loading) setMessages(readSavedMessages());
    setAgentChoice(readAgentChoice());
    loadedRef.current = true;
    setOpen(true);
  };

  const sendMessage = async (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || loading) return;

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

  // Enter sends (like a chat app). Shift + Enter makes a new line.
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  };

  const startNewChat = () => {
    setMessages([]);
    setQuestion('');
    setError(null);
  };

  const activeMode = MODES.find((item) => item.key === mode) ?? MODES[0];

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={openChat}
          aria-label="Chat with Saara AI"
          title="Chat with Saara AI"
          className="fixed bottom-24 right-5 z-[10000] inline-flex h-14 w-14 items-center justify-center rounded-full bg-neutral-900 text-emerald-400 shadow-[0_16px_35px_-14px_rgba(16,185,129,0.95)] ring-2 ring-emerald-500/70 transition-transform duration-300 hover:scale-110 focus:outline-none focus:ring-4 focus:ring-emerald-300 print:hidden"
        >
          <Headset className="h-7 w-7" strokeWidth={1.9} aria-hidden="true" />
          <span className="absolute right-0.5 top-0.5 flex h-3.5 w-3.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-neutral-900 bg-emerald-400" />
          </span>
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-label="Saara AI chat"
          className="saara-panel fixed inset-y-0 left-0 z-[10001] flex w-full flex-col border-r border-neutral-800 bg-[#0f0f0f] text-neutral-200 shadow-[12px_0_40px_-12px_rgba(0,0,0,0.6)] sm:w-[420px] print:hidden"
        >
          {/* Header */}
          <header className="flex items-center gap-3 border-b border-neutral-800 px-4 py-3">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white">
              <Headset className="h-6 w-6 text-emerald-600" strokeWidth={1.75} aria-hidden="true" />
              <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0f0f0f] bg-emerald-500" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white">Saara AI</p>
              <p className="truncate text-[11px] text-emerald-400" title={showAgent ? agent.summary : undefined}>
                {loading ? 'typing…' : showAgent ? `${agent.name} · online` : 'online'}
              </p>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={startNewChat}
                title="New chat"
                aria-label="New chat"
                className="rounded-lg p-2 text-neutral-400 transition hover:bg-white/5 hover:text-white"
              >
                <MessageSquarePlus className="h-4 w-4" />
              </button>
            )}
            <Link
              href={FULL_PAGE_PATH}
              onClick={() => setOpen(false)}
              title="Open full page"
              aria-label="Open full page"
              className="rounded-lg p-2 text-neutral-400 transition hover:bg-white/5 hover:text-white"
            >
              <Maximize2 className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => setOpen(false)}
              title="Close (Esc)"
              aria-label="Close chat"
              className="rounded-lg p-2 text-neutral-400 transition hover:bg-white/5 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </header>

          {/* Mode */}
          <div className="flex flex-wrap items-center gap-1 border-b border-neutral-800 px-3 py-2">
          <div role="tablist" aria-label="Assistant mode" className="flex flex-wrap gap-1">
            {MODES.map((item) => {
              const active = item.key === mode;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(item.key)}
                  className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                    active ? 'bg-emerald-600 text-white' : 'text-neutral-400 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
            <AgentPicker
              agents={agents}
              value={agentChoice}
              homeKey={agent?.key}
              className="ml-auto max-w-[170px] py-1 text-[11px]"
              onChange={(value) => {
                setAgentChoice(value);
                saveAgentChoice(value);
              }}
            />
          </div>

          {/* Conversation */}
          <div className="saara-scroll flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {messages.length === 0 && !loading && (
              <div className="mx-auto mt-8 max-w-[300px] rounded-2xl border border-neutral-800 bg-[#171717] px-4 py-4 text-center text-sm text-neutral-400">
                <p className="font-semibold text-white">Hi, I am Saara.</p>
                <p className="mt-1">
                  {showAgent && agent.summary
                    ? `I am your ${agent.name}: ${agent.summary}`
                    : 'Ask me how to do something in the system, or ask for a document or a process graph.'}
                </p>
                {showAgent && agent.examples.length > 0 && (
                  <div className="mt-3 space-y-1.5 text-left">
                    {agent.examples.slice(0, 3).map((example) => (
                      <button
                        key={example}
                        type="button"
                        onClick={() => {
                          setQuestion(example);
                          textareaRef.current?.focus();
                        }}
                        className="block w-full rounded-xl border border-neutral-800 bg-[#0f0f0f] px-3 py-2 text-xs text-neutral-300 transition hover:border-emerald-700 hover:text-white"
                      >
                        {example}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {messages.map((message) =>
              message.role === 'user' ? (
                <div key={message.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-emerald-600/90 px-3.5 py-2 text-sm text-white">
                    <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
                    <p className="mt-1 text-right text-[10px] text-emerald-100/80">
                      {modeLabel(message.mode)} ·{' '}
                      {new Date(message.timestamp).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
              ) : (
                <div key={message.id} className="flex justify-start">
                  <div className="w-full max-w-[92%] rounded-2xl rounded-bl-md border border-neutral-800 bg-[#171717] px-3.5 py-2.5 text-sm leading-relaxed text-neutral-300">
                    <AnswerContent content={message.content} id={`w-${message.id}`} />
                    <p className="mt-1.5 text-[10px] text-neutral-500">
                      {message.agentRouted && message.agentName && <span className="text-sky-300">{message.agentName} · </span>}
                      {modeLabel(message.mode)} ·{' '}
                      {new Date(message.timestamp).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
              )
            )}
            {loading && (
              <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-neutral-800 bg-[#171717] px-3.5 py-3">
                <span className="h-2 w-2 animate-bounce rounded-full bg-emerald-500" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-emerald-400 [animation-delay:120ms]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-emerald-300 [animation-delay:240ms]" />
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Input */}
          <form onSubmit={sendMessage} className="border-t border-neutral-800 px-3 pb-3 pt-2.5">
            {error && (
              <div className="mb-2 rounded-xl border border-rose-900/60 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">{error}</div>
            )}
            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={handleKeyDown}
                rows={2}
                maxLength={2000}
                placeholder={activeMode.placeholder}
                className="max-h-40 min-h-[44px] flex-1 resize-none rounded-2xl border border-neutral-800 bg-[#0b0b0b] px-3.5 py-2.5 text-sm text-neutral-100 placeholder:text-neutral-600 focus:border-emerald-700 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!question.trim() || loading}
                aria-label="Send"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-neutral-700 disabled:text-neutral-400"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                  <path d="M3.4 20.4 21 12 3.4 3.6 3.39 10.2 15 12 3.39 13.8z" />
                </svg>
              </button>
            </div>
            <p className="mt-1.5 flex items-center gap-1 text-[10px] text-neutral-600">
              <ShieldCheck className="h-3 w-3" />
              Enter to send, Shift + Enter for a new line. Names, NIC, phone and email are never sent to the AI.
            </p>
          </form>

          <style jsx>{`
            .saara-panel {
              animation: saaraSlideIn 220ms ease-out;
            }
            @keyframes saaraSlideIn {
              from {
                transform: translateX(-100%);
              }
              to {
                transform: translateX(0);
              }
            }
            @media (prefers-reduced-motion: reduce) {
              .saara-panel {
                animation: none;
              }
            }
            .saara-scroll {
              scrollbar-width: thin;
              scrollbar-color: #3f3f46 transparent;
            }
          `}</style>
        </section>
      )}
    </>
  );
}
