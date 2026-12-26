import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { Show, UserButton } from "@clerk/nextjs";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Lock,
  MessageSquare,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { Suspense } from "react";

import { SamplePreview } from "@/components/landing/sample-preview";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const STEPS = [
  {
    num: "01",
    title: "Upload",
    icon: UploadCloud,
    desc: "Drop any CSV or Excel (.xlsx) file up to 10 MB. Businexa stores it privately inside your workspace.",
  },
  {
    num: "02",
    title: "Understand",
    icon: SlidersHorizontal,
    desc: "Python profiles every column's unit and stats with personal fields masked; you confirm the detected meanings before building.",
  },
  {
    num: "03",
    title: "Act",
    icon: BarChart3,
    desc: "Explore tailored charts, filter by date or category, stream answers in dataset-scoped chat, and export PDF reports.",
  },
];

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Python calculates every number",
    desc: "The AI never invents metrics. Sums, averages, margins, and period comparisons are computed deterministically in Python.",
  },
  {
    icon: CheckCircle2,
    title: "Strict units, zero fake '$' signs",
    desc: "Currency symbols appear only on true money columns. Votes, ratings, ages, years, and IDs are never mislabeled or summed.",
  },
  {
    icon: SlidersHorizontal,
    title: "Confirm before building",
    desc: "Review detected domain, row meaning, and every column's unit and role before your dashboard is generated.",
  },
  {
    icon: MessageSquare,
    title: "Streaming chat per dataset",
    desc: "Ask questions in a side panel grounded in your dataset's real columns, with suggested prompts and separate history per file.",
  },
  {
    icon: FileText,
    title: "1:1 PDF reports",
    desc: "Generate reports titled after your dataset (e.g., Netflix Catalog Report) with numbers that match your dashboard exactly.",
  },
  {
    icon: Lock,
    title: "Private by workspace",
    desc: "Every dashboard, API route, file, and report requires login and server-side ownership checks.",
  },
];

const FAQS = [
  {
    q: "What file formats and sizes are supported?",
    a: "You can upload .csv (UTF-8 or Latin-1) and .xlsx (Excel) spreadsheets up to 10 MB and 100,000 rows.",
  },
  {
    q: "How does Businexa keep my spreadsheet data private?",
    a: "Emails, phone numbers, and personal names are masked before sample rows are sent to the AI model. The AI only receives column summaries and masked examples—never your full dataset. Every route checks account ownership on the server.",
  },
  {
    q: "What happens if the AI provider is unavailable?",
    a: "Businexa automatically fails over between Groq and Gemini. If both are temporarily unavailable, Python builds a clean neutral dashboard from your column types and stats without inventing sales labels.",
  },
  {
    q: "Can I fix a column if it was detected with the wrong unit?",
    a: "Yes. After uploading, the Confirm Understanding screen lets you change any column between Currency, Count, Percent, Rating, Date, ID, Category, or Text before building the dashboard.",
  },
];

export default async function HomePage() {
  const { isAuthenticated } = await auth();

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-border bg-card/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <BarChart3 className="size-4" />
            </div>
            <span className="text-base font-semibold tracking-tight">Businexa AI</span>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3">
            <ThemeToggle />
            <Suspense fallback={null}>
              <Show when="signed-out">
                <Link href="/sign-in">
                  <Button variant="ghost" size="sm">
                    Sign in
                  </Button>
                </Link>
                <Link href="/sign-up">
                  <Button size="sm">Get started</Button>
                </Link>
              </Show>
              <Show when="signed-in">
                <Link href="/dashboard">
                  <Button size="sm" variant="outline" className="gap-1.5">
                    Dashboard
                    <ArrowRight className="size-3.5" />
                  </Button>
                </Link>
                <UserButton />
              </Show>
            </Suspense>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-[1280px] px-4 pt-14 pb-12 sm:px-6 lg:px-8 lg:pt-20">
          <div className="mx-auto max-w-3xl text-center space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
              <Sparkles className="size-3.5 text-primary" />
              Schema-agnostic analytics for any CSV or Excel file
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
              Upload any spreadsheet. Get a dashboard built for that exact data.
            </h1>
            <p className="mx-auto max-w-2xl text-base text-muted-foreground sm:text-lg">
              Businexa AI inspects your columns and values, lets Python calculate every number, and gives you clear charts, Q&amp;A chat, and matching PDF reports.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link href={isAuthenticated ? "/onboarding" : "/sign-up"}>
                <Button size="lg" className="gap-2">
                  Get started
                  <ArrowRight className="size-4" />
                </Button>
              </Link>
              <a href="#sample-preview">
                <Button size="lg" variant="outline">
                  Try sample data
                </Button>
              </a>
            </div>
          </div>

          {/* Interactive Real Product Preview */}
          <div id="sample-preview" className="mt-12 scroll-mt-20">
            <SamplePreview isSignedIn={isAuthenticated} />
          </div>
        </section>

        {/* 3 Steps */}
        <section className="border-t border-border bg-card/50 py-16">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="max-w-xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                How it works
              </p>
              <h2 className="text-2xl font-bold tracking-tight">
                From raw spreadsheet to verified answers in three steps
              </h2>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
              {STEPS.map((step) => {
                const Icon = step.icon;
                return (
                  <Card key={step.num}>
                    <CardContent className="space-y-3 p-6">
                      <div className="flex items-center justify-between">
                        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <Icon className="size-5" />
                        </div>
                        <span className="font-mono text-xs font-semibold text-muted-foreground">
                          {step.num}
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-foreground">
                        {step.title}
                      </h3>
                      <p className="text-sm text-muted-foreground leading-relaxed">
                        {step.desc}
                      </p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* Features */}
        <section className="py-16">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <div className="max-w-xl space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                Built for accuracy
              </p>
              <h2 className="text-2xl font-bold tracking-tight">
                Designed to never misread your columns
              </h2>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f) => {
                const Icon = f.icon;
                return (
                  <Card key={f.title}>
                    <CardContent className="space-y-2.5 p-6">
                      <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Icon className="size-4" />
                      </div>
                      <h3 className="text-sm font-semibold text-foreground">
                        {f.title}
                      </h3>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {f.desc}
                      </p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* Supported Files & Privacy Note */}
        <section className="border-t border-border bg-card/50 py-14">
          <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-6 px-4 sm:px-6 md:grid-cols-2 lg:px-8">
            <Card>
              <CardContent className="space-y-3 p-6">
                <div className="flex items-center gap-2.5">
                  <FileSpreadsheet className="size-5 text-primary" />
                  <h2 className="text-base font-semibold">Supported files</h2>
                </div>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Upload <span className="font-mono text-foreground">.csv</span> (UTF-8 or Latin-1) and{" "}
                  <span className="font-mono text-foreground">.xlsx</span> Excel workbooks up to{" "}
                  <span className="font-medium text-foreground">10 MB</span> and{" "}
                  <span className="font-medium text-foreground">100,000 rows</span>. Works with sales logs, movie catalogs, HR rosters, salon bookings, clinic tables, and operational exports.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-3 p-6">
                <div className="flex items-center gap-2.5">
                  <Lock className="size-5 text-primary" />
                  <h2 className="text-base font-semibold">Privacy &amp; data isolation</h2>
                </div>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Emails, phone numbers, and personal names are masked before sample rows reach the AI. Workspaces, uploads, chat history, and PDF reports are isolated per account with server-side ownership checks, and you can delete all your data anytime from Settings.
                </p>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* FAQ */}
        <section className="py-16">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
            <h2 className="text-2xl font-bold tracking-tight">Frequently asked questions</h2>
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
              {FAQS.map((item) => (
                <Card key={item.q}>
                  <CardContent className="space-y-1.5 p-5">
                    <h3 className="text-sm font-semibold text-foreground">{item.q}</h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {item.a}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-card py-8">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-4 px-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <BarChart3 className="size-4 text-primary" />
            <span className="font-medium text-foreground">Businexa AI</span>
            <span>· Deterministic spreadsheet analytics</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/sign-in" className="hover:text-foreground">
              Sign in
            </Link>
            <Link href="/sign-up" className="hover:text-foreground">
              Get started
            </Link>
            <a href="#sample-preview" className="hover:text-foreground">
              Sample data
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
