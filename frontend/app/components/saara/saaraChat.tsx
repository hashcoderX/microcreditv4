'use client';

import { ReactNode, useEffect, useState } from 'react';
import axios from 'axios';

/*
 * Saara AI – shared chat parts, used by the Saara AI page and the floating chat button.
 * Privacy: the server removes customer / employee names, NIC, phone and email before anything
 * is sent to the AI provider (see AiAssistantController). This file only shows the answer.
 */

export type ModeKey = 'help' | 'document' | 'graph' | 'detail_finder' | 'database';

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  mode: ModeKey;
  content: string;
  timestamp: string;
};

export const CHAT_STORAGE_KEY = 'saara_ai_chat_v1';
export const MAX_SAVED_MESSAGES = 40;

export const MODES: Array<{ key: ModeKey; label: string; placeholder: string }> = [
  { key: 'help', label: 'Help', placeholder: 'Type your request…' },
  { key: 'document', label: 'Document', placeholder: 'Describe the SOP, memo or instruction document you need…' },
  { key: 'graph', label: 'Graph', placeholder: 'Describe the process you want as a flow graph…' },
  { key: 'detail_finder', label: 'Detail Finder', placeholder: 'Paste or describe the case to check for risks and missing details…' },
  { key: 'database', label: 'Database', placeholder: 'Ask about tables, columns and how they link (for example: how is a payment linked to a loan?)…' },
];

export const modeLabel = (mode: ModeKey) => MODES.find((item) => item.key === mode)?.label ?? 'Help';

export function readSavedMessages(): ChatMessage[] {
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

export function AnswerContent({ content, id }: { content: string; id: string }) {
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

/** Save the chat for this browser (the page and the floating chat share it). */
export function saveMessages(messages: ChatMessage[]) {
  try {
    localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-MAX_SAVED_MESSAGES)));
  } catch {
    // Storage full or blocked: the chat still works for this visit.
  }
}

/** Ask Saara. Returns the answer text, or throws an Error with a message for the user. */
export async function askSaara(apiBase: string, message: string, mode: ModeKey): Promise<string> {
  const token = localStorage.getItem('token');
  if (!token) throw new Error('Not authenticated. Please login first.');
  try {
    const response = await axios.post(
      `${apiBase}/ai/assistant/chat`,
      { message, skill: mode },
      { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
    );
    return String(response?.data?.answer || '').trim() || 'No answer returned.';
  } catch (err: unknown) {
    const backendMessage = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
    throw new Error(backendMessage || 'Saara AI could not answer. Please try again.');
  }
}
