import { AlertCircle, Bot, RotateCw, User } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface MessageItem {
  id?: string;
  role: "user" | "assistant";
  content: string;
  error?: boolean;
  retryQuestion?: string;
  createdAt?: Date | string;
}

interface MessageListProps {
  messages: MessageItem[];
  suggestedQuestions?: string[];
  onSelectSuggestion?: (question: string) => void;
  onRetry?: (question: string) => void;
}

export function MessageList({
  messages,
  suggestedQuestions = [],
  onSelectSuggestion,
  onRetry,
}: MessageListProps) {
  if (!messages || messages.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-6 text-center text-sm text-muted-foreground">
        <div className="mb-3 flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Bot className="size-5" />
        </div>
        <p className="font-medium text-foreground">Ask about this dataset</p>
        <p className="mt-1 max-w-xs text-xs">
          Answers are grounded in your verified Python computations and columns.
        </p>

        {suggestedQuestions.length > 0 && onSelectSuggestion ? (
          <div className="mt-4 flex w-full flex-col gap-1.5 text-left">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Suggested questions
            </p>
            {suggestedQuestions.slice(0, 4).map((q, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onSelectSuggestion(q)}
                className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-left text-xs text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                {q}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3 pr-1">
      {messages.map((msg, idx) => {
        const isUser = msg.role === "user";
        return (
          <div
            key={msg.id || idx}
            className={cn(
              "flex gap-2.5 text-sm",
              isUser ? "flex-row-reverse" : "flex-row",
            )}
          >
            <div
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-xs",
                isUser
                  ? "bg-primary text-primary-foreground"
                  : msg.error
                  ? "border border-destructive/30 bg-destructive/10 text-destructive"
                  : "border border-border bg-muted text-foreground",
              )}
            >
              {isUser ? (
                <User className="size-3.5" />
              ) : msg.error ? (
                <AlertCircle className="size-3.5" />
              ) : (
                <Bot className="size-3.5" />
              )}
            </div>
            <div
              className={cn(
                "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs",
                isUser
                  ? "rounded-tr-xs bg-primary text-primary-foreground"
                  : msg.error
                  ? "rounded-tl-xs border border-destructive/30 bg-destructive/10 text-foreground"
                  : "rounded-tl-xs border border-border bg-muted/40 text-foreground",
              )}
            >
              <p className="whitespace-pre-wrap">{msg.content}</p>
              {msg.error && msg.retryQuestion && onRetry ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => onRetry(msg.retryQuestion!)}
                  className="mt-2 gap-1.5"
                >
                  <RotateCw className="size-3" />
                  Retry
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
