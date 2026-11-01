import { useState, type ReactNode } from "react";
import {
  SEENE_BRAND,
  SEENE_INIT_COMMAND,
  SEENE_NPM_INSTALL_COMMAND,
} from "../core/branding";
import { FrameSection } from "./site";
import { StudioPreviewDemo } from "./StudioPreviewDemo";
import { importHref, WALKTHROUGH_DEMO_URL } from "./api";
import { validateWebsiteUrl } from "../core/url";

const RECIPE_EXAMPLE = `{
  "version": 1,
  "id": "hero-showcase",
  "title": "Hero Showcase",
  "compositionType": "scene",
  "definition": {
    "scene": {
      "camera": { "perspective": 1600, "z": 120, "rotateY": -6 },
      "focus": { "distance": 1280, "fStop": 2.8, "maxBlur": 8 },
      "nodes": [{ "id": "host" }]
    },
    "motion": {
      "durationMs": 5000,
      "speed": 1,
      "tracks": [{
        "target": { "kind": "camera" },
        "property": "z",
        "keyframes": [
          { "timeMs": 0, "value": 120, "easing": "easeInOut" },
          { "timeMs": 5000, "value": 20, "easing": "easeInOut" }
        ]
      }]
    }
  }
}`;

const COMPONENT_EXAMPLE = `import { Scene, Surface } from "@thatg33k/seene";
import HeroSection from "@/components/HeroSection";
import recipe from "./hero-showcase.scene.json";

export default function HeroScene() {
  return (
    <Scene
      camera={recipe.definition.scene.camera}
      focus={recipe.definition.scene.focus}
      motion={recipe.definition.motion}
      recipeNodes={recipe.definition.scene.nodes}
    >
      <Surface id="host">
        <HeroSection />
      </Surface>
    </Scene>
  );
}`;

function ExternalLink({
  href,
  className = "",
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noreferrer noopener"
    >
      {children}
    </a>
  );
}

function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="seene-btn seene-btn-secondary seene-btn-nav shrink-0"
      onClick={() => {
        void navigator.clipboard?.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? "Copied!" : (label ?? "Copy")}
    </button>
  );
}

function CommandLine({
  value,
  copy = true,
}: {
  value: string;
  copy?: boolean;
}) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 rounded-xl border border-[var(--seene-border)] bg-[var(--seene-surface)] p-3.5 sm:flex-row sm:items-center justify-between">
      <div className="flex w-full min-w-0 items-center gap-2">
        <span className="text-[var(--seene-text-muted)] font-mono">$</span>
        <code className="min-w-0 max-w-full flex-1 overflow-x-auto whitespace-nowrap px-1 font-mono text-xs sm:text-sm text-[var(--seene-text)]">
          {value}
        </code>
      </div>
      {copy ? <CopyButton value={value} /> : null}
    </div>
  );
}

function InteractiveDemoCard() {
  return <StudioPreviewDemo />;
}

export function LandingView() {
  const [urlInput, setUrlInput] = useState("");
  const [urlError, setUrlError] = useState("");

  const handleUrlSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const validation = validateWebsiteUrl(urlInput);
    if (!validation.valid) {
      setUrlError(validation.error ?? "Enter a valid website URL.");
      return;
    }
    setUrlError("");
    window.location.hash = importHref(validation.normalized!).slice(1);
  };

  return (
    <>
      {/* Hero Section */}
      <FrameSection
        label="Overview"
        edge="bottom"
        rails={[
          { kind: "solid", flex: 2 },
          { kind: "dashed", flex: 3 },
          { kind: "solid", flex: 4 },
        ]}
      >
        <div className="relative py-14 text-center sm:py-20">
          <p className="inline-flex items-center gap-2 rounded-full border border-[var(--seene-border)] bg-[var(--seene-surface)] px-4 py-1.5 font-mono text-xs text-[var(--seene-text-muted)] shadow-sm">
            <span
              className="h-2 w-2 rounded-full bg-[var(--seene-accent)]"
              aria-hidden="true"
            />
            {SEENE_BRAND.packageName} · {SEENE_BRAND.license} licensed
          </p>

          <h1 className="seene-hero-rise mx-auto mt-6 max-w-4xl text-balance text-[2.15rem] font-semibold tracking-tight leading-[1.08] sm:text-6xl lg:text-7xl">
            Turn websites into cinematic walkthroughs.
          </h1>

          <p className="seene-hero-rise mx-auto mt-6 max-w-2xl text-pretty text-base sm:text-lg leading-relaxed text-[var(--seene-text-muted)]">
            Explore real websites, compose guided scenes, and create polished product walkthroughs.
          </p>

          {/* Primary Action: Website URL Input Form */}
          <div className="mx-auto mt-8 max-w-xl rounded-2xl border border-[var(--seene-border)] bg-[var(--seene-surface)] p-5 shadow-lg text-left">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--seene-text-muted)] mb-2.5">
              Start with a website URL
            </p>
            <form className="flex flex-col gap-2.5 sm:flex-row sm:items-center" onSubmit={handleUrlSubmit}>
              <label className="sr-only" htmlFor="hero-url-input">Website URL</label>
              <input
                id="hero-url-input"
                type="text"
                className="w-full rounded-xl border border-[var(--seene-border)] bg-[var(--seene-bg)] px-4 py-3 font-mono text-sm text-[var(--seene-text)] placeholder:text-[var(--seene-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--seene-accent)]"
                placeholder="https://your-website.com"
                value={urlInput}
                onChange={e => setUrlInput(e.target.value)}
                spellCheck={false}
                autoComplete="off"
              />
              <button type="submit" className="seene-btn seene-btn-primary seene-btn-cta shrink-0 whitespace-nowrap px-5 py-3">
                Create walkthrough →
              </button>
            </form>
            <p className="mt-2.5 font-mono text-[11px] text-[var(--seene-text-muted)]">
              No npm package installation required. Supports live websites, staging links, and local dev servers (http://localhost:3000).
            </p>
            {urlError ? <p role="alert" className="mt-2 text-xs text-red-500 font-medium">{urlError}</p> : null}
          </div>

          {/* Secondary Action Link & Demo Link */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-sm">
            <a href="#install" aria-label="Integrate Seene with React" className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[var(--seene-text-muted)] hover:text-[var(--seene-text)] transition-colors">
              <span>Secondary workflow:</span>
              <span className="text-[var(--seene-accent)] underline underline-offset-4">Integrate with React →</span>
            </a>
            <a href={WALKTHROUGH_DEMO_URL} className="seene-btn seene-btn-secondary seene-btn-nav">
              Watch the walkthrough
            </a>
          </div>

          {/* Interactive Demonstration */}
          <div className="mt-12">
            <InteractiveDemoCard />
          </div>
        </div>
      </FrameSection>

      {/* Secondary Workflow: React Package Integration */}
      <FrameSection
        label="React Integration"
        edge="both"
        texture
        rails={[
          { kind: "solid", flex: 4 },
          { kind: "dashed", flex: 2 },
          { kind: "solid", flex: 2 },
        ]}
      >
        <div id="install" className="py-16">
          <div className="text-center max-w-2xl mx-auto">
            <p className="font-mono text-xs uppercase tracking-wider text-[var(--seene-accent)] mb-2">Secondary Workflow</p>
            <h2 className="seene-h2 text-3xl sm:text-4xl">
              Integrate with React Applications
            </h2>
            <p className="mt-3 text-sm text-[var(--seene-text-muted)] leading-relaxed">
              Work directly inside your React codebase with component instrumentation, real router integration, depth-of-field controls, and local MP4 rendering.
            </p>
          </div>

          <div className="mx-auto mt-10 max-w-3xl text-left space-y-8">
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-[var(--seene-accent)] bg-[var(--seene-surface-2)] border border-[var(--seene-border)] px-2.5 py-1 rounded-md">
                  01. INSTALL & INIT
                </span>
                <h3 className="text-base font-semibold text-[var(--seene-text)]">
                  Add to your React project
                </h3>
              </div>
              <CommandLine value={SEENE_NPM_INSTALL_COMMAND} />
              <CommandLine value={SEENE_INIT_COMMAND} />
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-[var(--seene-accent)] bg-[var(--seene-surface-2)] border border-[var(--seene-border)] px-2.5 py-1 rounded-md">
                  02. AUTHOR RECIPE & COMPONENT
                </span>
                <h3 className="text-base font-semibold text-[var(--seene-text)]">
                  Compose React scenes
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-[var(--seene-text-muted)]">
                Create scene recipes and component surfaces in <code className="font-mono text-xs bg-[var(--seene-surface-2)] px-1.5 py-0.5 rounded">src/seene/scenes/</code>.
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="min-w-0">
                  <p className="mb-1.5 font-mono text-xs text-[var(--seene-text-muted)]" data-seene-example="recipe">hero-showcase.scene.json</p>
                  <pre className="w-full min-w-0 max-w-full overflow-x-auto rounded-xl border border-[var(--seene-border)] bg-[var(--seene-surface)] p-3.5 font-mono text-xs leading-relaxed text-[var(--seene-text)]">
                    <code>{RECIPE_EXAMPLE}</code>
                  </pre>
                </div>
                <div className="min-w-0">
                  <p className="mb-1.5 font-mono text-xs text-[var(--seene-text-muted)]" data-seene-example="component">hero-showcase.tsx</p>
                  <pre className="w-full min-w-0 max-w-full overflow-x-auto rounded-xl border border-[var(--seene-border)] bg-[var(--seene-surface)] p-3.5 font-mono text-xs leading-relaxed text-[var(--seene-text)]">
                    <code>{COMPONENT_EXAMPLE}</code>
                  </pre>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-[var(--seene-accent)] bg-[var(--seene-surface-2)] border border-[var(--seene-border)] px-2.5 py-1 rounded-md">
                  03. LAUNCH STUDIO
                </span>
                <h3 className="text-base font-semibold text-[var(--seene-text)]">
                  Open Studio with dev server
                </h3>
              </div>
              <CommandLine value="npx seene open --url http://localhost:3000" />
            </div>
          </div>
        </div>
      </FrameSection>

      {/* Footer */}
      <FrameSection label="Footer" edge="top">
        <footer className="flex flex-col gap-6 py-10 text-xs sm:text-sm text-[var(--seene-text-muted)] sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-sm space-y-2">
            <p className="text-base font-semibold tracking-tight text-[var(--seene-text)]">
              {SEENE_BRAND.name}
            </p>
            <p>{SEENE_BRAND.tagline}</p>
            <p className="text-xs text-[var(--seene-text-muted)]">
              Built by{" "}
              <ExternalLink
                className="underline underline-offset-2"
                href={SEENE_BRAND.maintainerProfile}
              >
                {SEENE_BRAND.maintainer}
              </ExternalLink>{" "}
              · {SEENE_BRAND.creator}
            </p>
          </div>
          <nav
            aria-label="Footer navigation"
            className="grid gap-2 sm:grid-cols-2 sm:gap-x-10 text-xs"
          >
            <ExternalLink
              className="hover:text-[var(--seene-text)] transition-colors"
              href={SEENE_BRAND.repository}
            >
              GitHub Repository
            </ExternalLink>
            <ExternalLink
              className="hover:text-[var(--seene-text)] transition-colors"
              href={SEENE_BRAND.npm}
            >
              npm Package
            </ExternalLink>
            <ExternalLink
              className="hover:text-[var(--seene-text)] transition-colors"
              href={SEENE_BRAND.docs}
            >
              Documentation
            </ExternalLink>
            <ExternalLink
              className="hover:text-[var(--seene-text)] transition-colors"
              href={SEENE_BRAND.examples}
            >
              Examples
            </ExternalLink>
            <ExternalLink
              className="hover:text-[var(--seene-text)] transition-colors"
              href={SEENE_BRAND.issues}
            >
              Issues & Feedback
            </ExternalLink>
            <ExternalLink
              className="hover:text-[var(--seene-text)] transition-colors"
              href={`${SEENE_BRAND.repository}/blob/main/LICENSE`}
            >
              MIT License
            </ExternalLink>
          </nav>
        </footer>
      </FrameSection>
    </>
  );
}
