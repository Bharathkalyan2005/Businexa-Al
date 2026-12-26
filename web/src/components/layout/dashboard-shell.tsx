"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Database,
  FileText,
  LayoutDashboard,
  Settings,
  Upload,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";

interface MobileNavContextValue {
  openDrawer: () => void;
}

const MobileNavContext = createContext<MobileNavContextValue>({
  openDrawer: () => {},
});

export function useMobileNav() {
  return useContext(MobileNavContext);
}

type SidebarContentProps = {
  businessId: string;
  businessName: string;
  onNavigate?: () => void;
  showClose?: boolean;
  onClose?: () => void;
};

const navItems = [
  { label: "Dashboard", href: "", icon: LayoutDashboard },
  { label: "Datasets", href: "/datasets", icon: Database },
  { label: "Upload", href: "/upload", icon: Upload },
  { label: "Reports", href: "/reports", icon: FileText },
  { label: "Settings", href: "/settings", icon: Settings },
] as const;

function SidebarContent({
  businessId,
  businessName,
  onNavigate,
  showClose,
  onClose,
}: SidebarContentProps) {
  const pathname = usePathname();
  const basePath = `/dashboard/${businessId}`;

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center justify-between border-b border-sidebar-border px-6 py-5">
        <Link
          href={`/dashboard/${businessId}`}
          onClick={onNavigate}
          className="flex items-center gap-2.5"
        >
          <div className="flex size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground shadow-sm">
            <BarChart3 className="size-4" />
          </div>
          <span className="text-base font-semibold tracking-tight text-white">
            Businexa AI
          </span>
        </Link>
        {showClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-sidebar-accent hover:text-white"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      <div className="px-6 pt-4 pb-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
          Workspace
        </p>
        <p className="mt-1 truncate text-sm font-medium text-slate-100">
          {businessName}
        </p>
      </div>

      <nav className="flex flex-1 flex-col gap-1 px-3 py-3" aria-label="Workspace navigation">
        {navItems.map((item) => {
          const href = `${basePath}${item.href}`;
          const isActive =
            item.href === ""
              ? pathname === basePath
              : pathname.startsWith(href);
          const Icon = item.icon;

          return (
            <Link
              key={item.label}
              href={href}
              onClick={onNavigate}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "bg-sidebar-primary text-white shadow-sm"
                  : "text-slate-300 hover:bg-sidebar-accent hover:text-white",
              )}
            >
              <Icon className="size-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-sidebar-border px-6 py-4">
        <p className="text-xs text-slate-400">Verified Python Analytics</p>
      </div>
    </div>
  );
}

export function DashboardShell({
  businessId,
  businessName,
  children,
}: {
  businessId: string;
  businessName: string;
  children: React.ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  return (
    <MobileNavContext.Provider value={{ openDrawer: () => setDrawerOpen(true) }}>
      <div className="flex min-h-screen bg-background text-foreground">
        {/* Desktop fixed sidebar */}
        <aside className="hidden w-64 shrink-0 border-r border-sidebar-border md:block">
          <div className="sticky top-0 h-screen">
            <SidebarContent businessId={businessId} businessName={businessName} />
          </div>
        </aside>

        {/* Mobile slide-over drawer */}
        {drawerOpen ? (
          <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true">
            <div
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
              onClick={() => setDrawerOpen(false)}
            />
            <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col shadow-xl">
              <SidebarContent
                businessId={businessId}
                businessName={businessName}
                showClose
                onClose={() => setDrawerOpen(false)}
                onNavigate={() => setDrawerOpen(false)}
              />
            </aside>
          </div>
        ) : null}

        {/* Main content column */}
        <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden">
          {children}
        </div>
      </div>
    </MobileNavContext.Provider>
  );
}
