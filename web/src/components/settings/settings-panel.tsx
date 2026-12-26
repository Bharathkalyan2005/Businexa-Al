"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Monitor,
  Moon,
  Save,
  Sun,
  Trash2,
  User,
} from "lucide-react";

import { useTheme, type Theme } from "@/components/theme/theme-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BUSINESS_TYPE_OPTIONS } from "@/lib/constants";
import type { BusinessType } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

interface SettingsPanelProps {
  user: {
    name: string | null;
    email: string;
  };
  business: {
    id: string;
    name: string;
    businessType: BusinessType;
  };
}

export function SettingsPanel({ user, business }: SettingsPanelProps) {
  const router = useRouter();
  const { openUserProfile, signOut } = useClerk();
  const { theme, setTheme } = useTheme();

  const [name, setName] = useState(business.name);
  const [businessType, setBusinessType] = useState<BusinessType>(business.businessType);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    setSaveError(null);

    try {
      const res = await fetch(`/api/workspaces/${business.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), businessType }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setSaveError(data.error ?? "Failed to update workspace.");
      } else {
        setSaveMessage("Workspace updated.");
        router.refresh();
      }
    } catch {
      setSaveError("Network error while updating workspace.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAllData = async () => {
    if (confirmText.trim().toUpperCase() !== "DELETE") return;
    setDeleting(true);
    setDeleteError(null);

    try {
      const res = await fetch("/api/account/data", { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setDeleteError(data.error ?? "Failed to delete data.");
        setDeleting(false);
      } else {
        router.push("/onboarding");
        router.refresh();
      }
    } catch {
      setDeleteError("Network error while deleting your data.");
      setDeleting(false);
    }
  };

  const themeOptions: { value: Theme; label: string; icon: React.ElementType }[] = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
  ];

  return (
    <div className="max-w-2xl space-y-6">
      {/* Profile */}
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Your authenticated Clerk account details.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <User className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {user.name || "Businexa User"}
              </p>
              <p className="truncate text-xs text-muted-foreground">{user.email}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openUserProfile()}
            >
              Manage account
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => signOut({ redirectUrl: "/" })}
            >
              Sign out
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Workspace */}
      <Card>
        <CardHeader>
          <CardTitle>Workspace</CardTitle>
          <CardDescription>Update your workspace name and default category.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveWorkspace} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ws-name">Workspace name</Label>
              <Input
                id="ws-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                disabled={saving}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ws-type">Default category</Label>
              <Select
                value={businessType}
                onValueChange={(v) => v && setBusinessType(v as BusinessType)}
                disabled={saving}
              >
                <SelectTrigger id="ws-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BUSINESS_TYPE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {saveError ? (
              <p className="text-xs text-destructive">{saveError}</p>
            ) : null}
            {saveMessage ? (
              <p className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-3.5" />
                {saveMessage}
              </p>
            ) : null}

            <Button type="submit" size="sm" disabled={saving || !name.trim()} className="gap-2">
              {saving ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              Save changes
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Theme */}
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>Choose light, dark, or match your system setting.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-2">
            {themeOptions.map((opt) => {
              const Icon = opt.icon;
              const active = theme === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTheme(opt.value)}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors",
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Delete my data */}
      <Card className="border-destructive/30">
        <CardHeader>
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="size-4" />
            <CardTitle className="text-destructive">Delete my data</CardTitle>
          </div>
          <CardDescription>
            Permanently delete all your workspaces, uploaded datasets, dashboards, chat history, and PDF reports. This cannot be undone.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="delete-confirm" className="text-xs">
              Type <span className="font-mono font-semibold">DELETE</span> to confirm
            </Label>
            <Input
              id="delete-confirm"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
              disabled={deleting}
              className="max-w-xs text-xs"
            />
          </div>

          {deleteError ? (
            <p className="text-xs text-destructive">{deleteError}</p>
          ) : null}

          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={deleting || confirmText.trim().toUpperCase() !== "DELETE"}
            onClick={handleDeleteAllData}
            className="gap-2"
          >
            {deleting ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Deleting all data...
              </>
            ) : (
              <>
                <Trash2 className="size-3.5" />
                Delete all my data
              </>
            )}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
