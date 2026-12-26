"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Send, Sparkles, Trash2, X } from "lucide-react";

import { askBusinessQuestion } from "@/actions/chat";
import { MessageItem, MessageList } from "@/components/chat/message-list";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface ChatPanelProps {
  businessId: string;
  datasetId?: string;
  datasetTitle?: string;
  initialMessages: MessageItem[];
  suggestedQuestions?: string[];
  onClose?: () => void;
  isSidePanel?: boolean;
}

export function ChatPanel({
  businessId,
  datasetId,
  datasetTitle,
  initialMessages,
  suggestedQuestions = [],
  onClose,
  isSidePanel = false,
}: ChatPanelProps) {
  const [messages, setMessages] = useState<MessageItem[]>(initialMessages);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isStreaming]);

  const sendQuestion = async (rawQuestion: string) => {
    const text = rawQuestion.trim();
    if (!text || isStreaming) return;

    setInput("");
    setIsStreaming(true);

    const userMsg: MessageItem = {
      id: `user-${Date.now()}`,
      role: "user",
      content: text,
    };
    const assistantId = `assistant-${Date.now()}`;
    const placeholderMsg: MessageItem = {
      id: assistantId,
      role: "assistant",
      content: "",
    };

    setMessages((prev) => [...prev, userMsg, placeholderMsg]);

    if (!datasetId) {
      // Legacy fallback when no datasetId
      const res = await askBusinessQuestion(businessId, text);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? res.answer
              ? { ...m, content: res.answer }
              : {
                  ...m,
                  content: res.error || "Could not get an answer right now.",
                  error: true,
                  retryQuestion: text,
                }
            : m,
        ),
      );
      setIsStreaming(false);
      return;
    }

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          datasetId,
          question: text,
        }),
      });

      if (!res.ok || !res.body) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || "Chat service is temporarily unavailable.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        accumulated += chunk;

        if (accumulated.includes("[ERROR]")) {
          const cleanErr = accumulated.split("[ERROR]").pop()?.trim() || "Stream failed.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: cleanErr,
                    error: true,
                    retryQuestion: text,
                  }
                : m,
            ),
          );
          break;
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: accumulated } : m,
          ),
        );
      }

      if (!accumulated.trim()) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: "No response received. Please retry.",
                  error: true,
                  retryQuestion: text,
                }
              : m,
          ),
        );
      }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : "Could not reach the chat service.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: errMsg,
                error: true,
                retryQuestion: text,
              }
            : m,
        ),
      );
    } finally {
      setIsStreaming(false);
    }
  };

  const handleClearHistory = async () => {
    if (!datasetId || isStreaming) return;
    try {
      const res = await fetch(`/api/chat?datasetId=${datasetId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setMessages([]);
      }
    } catch {
      // ignore
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendQuestion(input);
    }
  };

  return (
    <Card
      className={
        isSidePanel
          ? "flex h-full flex-col rounded-none border-0 border-l border-border shadow-none lg:rounded-[12px] lg:border"
          : "flex h-[500px] flex-col"
      }
    >
      <CardHeader className="border-b border-border pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Sparkles className="size-4" />
            </div>
            <div className="min-w-0">
              <CardTitle className="truncate text-sm font-semibold">
                Ask Your Data
              </CardTitle>
              <CardDescription className="truncate text-[11px]">
                {datasetTitle ? `Scoped to ${datasetTitle}` : "Grounded Q&A"}
              </CardDescription>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {messages.length > 0 && datasetId ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={handleClearHistory}
                disabled={isStreaming}
                title="Clear conversation"
                aria-label="Clear conversation"
              >
                <Trash2 className="size-3.5 text-muted-foreground" />
              </Button>
            ) : null}
            {onClose ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={onClose}
                aria-label="Close chat panel"
              >
                <X className="size-4" />
              </Button>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between overflow-hidden p-4">
        <div ref={scrollRef} className="flex-1 overflow-y-auto pr-1">
          <MessageList
            messages={messages}
            suggestedQuestions={suggestedQuestions}
            onSelectSuggestion={(q) => sendQuestion(q)}
            onRetry={(q) => sendQuestion(q)}
          />
          {isStreaming ? (
            <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              <span>Streaming verified answer...</span>
            </div>
          ) : null}
        </div>

        <div className="mt-3 space-y-2 border-t border-border pt-3">
          {messages.length > 0 && suggestedQuestions.length > 0 ? (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {suggestedQuestions.slice(0, 3).map((q, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={isStreaming}
                  onClick={() => sendQuestion(q)}
                  className="shrink-0 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  {q}
                </button>
              ))}
            </div>
          ) : null}

          <div className="flex items-center gap-2">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about this dataset..."
              disabled={isStreaming}
              className="flex-1 text-xs"
            />
            <Button
              type="button"
              onClick={() => sendQuestion(input)}
              disabled={isStreaming || !input.trim()}
              size="icon"
              aria-label="Send question"
            >
              {isStreaming ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
