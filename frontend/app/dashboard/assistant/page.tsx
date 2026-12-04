"use client";

import { useEffect, useRef, useState } from "react";
import { Menu } from "lucide-react";
import type { StoredConversation } from "@/types/conversation-metadata";
import {
  createUserMessage,
  sendMessageStreaming,
  loadServerMessages,
  archiveServerConversation,
  deleteServerConversation,
  detectSupportedMarketSymbol,
} from "@/services/ai/assistant.service";
import * as mgr from "@/services/ai/conversation-manager.service";
import { getConversations } from "@/services/ai/conversation.service";
import ConversationSidebar from "@/components/ai/ConversationSidebar";
import ChatWindow from "@/components/ai/ChatWindow";
import ChatInput from "@/components/ai/ChatInput";
import PromptSuggestions from "@/components/ai/PromptSuggestions";
import Drawer from "@/components/ui/Drawer";
import type { DisplayMessage } from "@/components/ai/MessageBubble";
import { useCurrentUser } from "@/hooks/useCurrentUser";

export default function AssistantPage() {
  const { user } = useCurrentUser();
  const [list, setList] = useState<StoredConversation[]>([]);
  const [active, setActive] = useState<StoredConversation | null>(null);
  // Sprint UI-02.7 - the conversation list had no mobile presentation at all
  // (see ConversationSidebar.tsx's own header comment). This mirrors it into
  // a Drawer below md, opened from a hamburger in the chat header strip.
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Sprint L2.4 - the in-progress assistant reply. Never persisted on every
  // token (that would hammer localStorage); it exists only to render
  // progressive text, and becomes one real, single mgr.addMessage() call
  // once the stream finishes, is stopped, or fails.
  const [streamingDraft, setStreamingDraft] = useState<DisplayMessage | null>(null);
  // Sprint D2.3.S2 - real progress signals, never fabricated: `stage` mirrors
  // the chat route's NDJSON stage events, `showElapsed` is true only while
  // on the blocking market-analysis path (which has no stages to report, so
  // a ticking elapsed-time counter is the honest alternative to static dots).
  const [stage, setStage] = useState<string | null>(null);
  const [showElapsed, setShowElapsed] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const draftRef = useRef<string>("");

  const refresh = async () => setList(await mgr.loadRecent());

  useEffect(() => {
    // Local conversation storage is scoped per-user (see conversation.
    // repository.ts) so a second account signing in on the same browser
    // never sees the previous account's sidebar history - must run before
    // any load/save below. Skipped (nothing loads) until the user is known.
    if (!user) return;
    mgr.setNamespace(user.id);
    (async () => {
      await refresh();
      const id = await mgr.selectedId.get();
      const all = await mgr.loadRecent();
      setActive(all.find((c) => c.id === id) ?? all[0] ?? null);

      // Sprint 15C.9 - discover server conversations this device doesn't
      // know about yet (localStorage loss, a different browser/device, or
      // simply never having sent a message from here). Never touches an
      // existing local conversation - see reconcileServerConversations for
      // the exact skip/duplicate-prevention rule. Cache bypassed
      // (cacheTtlMs: 0) so recovery reflects current server state rather
      // than a stale cached list. Failure here (offline, logged out mid
      // -load, etc.) must not break the page.
      try {
        const serverList = await getConversations({ cacheTtlMs: 0 });
        if (serverList.length > 0) {
          const recovered = await mgr.reconcileServerConversations(serverList);
          if (recovered.length > 0) await refresh();
        }
      } catch {
        // Non-fatal - local conversations already loaded above are unaffected.
      }
    })();
    // Only user.id is actually used (to scope local storage) - depending on
    // the whole user object would re-run this on every context re-render
    // that produces a new object reference with the same id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Sprint 15C.6 - restore history for a conversation that is linked to the
  // server (has a serverConversationId) but has no local messages of its
  // own, e.g. localStorage was cleared or this is a different browser.
  // Never overwrites messages that already exist locally (see
  // conversation-manager.service.ts's hydrateFromServer).
  useEffect(() => {
    if (!active || !active.serverConversationId || active.messages.length > 0) return;
    const conv = active;
    (async () => {
      const serverMessages = await loadServerMessages(conv.serverConversationId!);
      if (serverMessages.length === 0) return;
      const hydrated = await mgr.hydrateFromServer(conv, serverMessages);
      setActive((current) => (current?.id === conv.id ? hydrated : current));
      await refresh();
    })();
  }, [active]);

  const select = async (id: string) => {
    const conv = list.find((c) => c.id === id) ?? null;
    setActive(conv);
    await mgr.selectedId.set(id);
  };

  const newChat = async () => {
    const conv = await mgr.createConversation();
    await mgr.selectedId.set(conv.id);
    setActive(conv);
    await refresh();
  };

  const handleSend = async (text: string) => {
    setError(null);
    let conv = active ?? (await mgr.createConversation());
    conv = await mgr.addMessage(conv, createUserMessage(text));
    setActive(conv);
    await refresh();

    setThinking(true);
    setStage(null);
    setShowElapsed(detectSupportedMarketSymbol(text) !== null);
    draftRef.current = "";
    const draftId = `m-${Date.now()}-draft`;
    const draftCreatedAt = new Date().toISOString();
    setStreamingDraft({ id: draftId, role: "assistant", content: "", createdAt: draftCreatedAt });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await sendMessageStreaming(
        { conversationId: conv.id, message: text, serverConversationId: conv.serverConversationId },
        (chunk) => {
          setThinking(false);
          draftRef.current += chunk;
          setStreamingDraft((d) => (d ? { ...d, content: draftRef.current } : d));
        },
        controller.signal,
        (s) => setStage(s),
      );

      const finalMessage: DisplayMessage =
        res.kind === "market-analysis"
          ? {
              id: draftId,
              role: "assistant",
              content: res.result.summary,
              createdAt: draftCreatedAt,
              marketAnalysis: res.result,
            }
          : {
              id: draftId,
              role: "assistant",
              content: res.fullText,
              createdAt: draftCreatedAt,
              sources: res.sources,
              intelligence: res.intelligence,
            };

      if (res.kind === "chat" && res.serverConversationId && res.serverConversationId !== conv.serverConversationId) {
        conv = await mgr.setServerConversationId(conv, res.serverConversationId);
      }
      conv = await mgr.addMessage(conv, finalMessage);
      setActive(conv);
      await refresh();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        // Honest partial result: whatever real text actually streamed
        // before Stop was pressed, never discarded and never pretended to
        // be a complete answer.
        if (draftRef.current.trim().length > 0) {
          const partial: DisplayMessage = {
            id: draftId,
            role: "assistant",
            content: draftRef.current,
            createdAt: draftCreatedAt,
          };
          conv = await mgr.addMessage(conv, partial);
          setActive(conv);
          await refresh();
        }
      } else {
        setError("Something went wrong. Try again.");
      }
    } finally {
      setThinking(false);
      setStreamingDraft(null);
      setStage(null);
      setShowElapsed(false);
      abortControllerRef.current = null;
    }
  };

  const handleStop = () => abortControllerRef.current?.abort();

  const handleRetry = () => {
    const lastUser = [...(active?.messages ?? [])].reverse().find((m) => m.role === "user");
    if (lastUser) void handleSend(lastUser.content);
  };

  const handleCopy = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
    } catch {
      // best-effort - clipboard permission may be denied
    }
  };

  const messages: DisplayMessage[] = [...(active?.messages ?? []), ...(streamingDraft ? [streamingDraft] : [])];
  const isGenerating = thinking || streamingDraft !== null;

  const sidebarProps = {
    conversations: list,
    activeId: active?.id ?? null,
    onNew: newChat,
    onRename: async (id: string, title: string) => { const c = list.find((x) => x.id === id); if (c) { await mgr.rename(c, title); await refresh(); } },
    onDelete: async (id: string) => {
      // Sprint 15C.8 - best-effort propagation; the local delete always
      // proceeds regardless of the server call's outcome.
      const c = list.find((x) => x.id === id);
      if (c?.serverConversationId) await deleteServerConversation(c.serverConversationId);
      await mgr.deleteConversation(id);
      if (active?.id === id) setActive(null);
      await refresh();
    },
    onPin: async (id: string, p: boolean) => { const c = list.find((x) => x.id === id); if (c) { await mgr.setPinned(c, p); await refresh(); } },
    onArchive: async (id: string, a: boolean) => {
      // Sprint 15C.8 - best-effort propagation, same rationale as onDelete.
      const c = list.find((x) => x.id === id);
      if (c) {
        if (c.serverConversationId) await archiveServerConversation(c.serverConversationId, a);
        await mgr.setArchived(c, a);
        await refresh();
      }
    },
  };

  return (
    <div className="flex h-[calc(100vh-2rem)] overflow-hidden rounded-xl border border-border bg-ink text-text">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-border md:flex">
        <ConversationSidebar {...sidebarProps} onSelect={select} />
      </aside>

      <Drawer open={mobileSidebarOpen} onClose={() => setMobileSidebarOpen(false)} side="left" title="Conversations">
        <ConversationSidebar
          {...sidebarProps}
          onSelect={async (id) => {
            await select(id);
            setMobileSidebarOpen(false);
          }}
        />
      </Drawer>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sprint IA4 - a compact eyebrow, not the full PageHeader primitive: this is a chat-shell header strip that must stay thin so ChatWindow keeps the rest of the viewport height, not a full page hero. Same gold-eyebrow visual language as the rest of Intelligence, sized for this context. */}
        <header className="flex items-start gap-3 border-b border-border px-4 py-3">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Open conversation list"
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-text-2 transition hover:text-text md:hidden"
          >
            <Menu size={18} aria-hidden="true" />
          </button>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-gold">AI Assistant</p>
            <h1 className="mt-0.5 text-lg font-bold">AI Strategy Assistant</h1>
            <p className="text-xs text-text-3">Research markets, strategies, and trading concepts - conversations are saved automatically</p>
          </div>
        </header>

        <ChatWindow
          messages={messages}
          thinking={thinking}
          error={error}
          streamingId={streamingDraft?.id ?? null}
          onCopy={handleCopy}
          onRetry={handleRetry}
          stage={stage}
          showElapsed={showElapsed}
        />

        <div className="px-4 py-2">
          <PromptSuggestions onPick={handleSend} />
        </div>

        <ChatInput onSend={handleSend} onStop={handleStop} isGenerating={isGenerating} />
      </div>
    </div>
  );
}
