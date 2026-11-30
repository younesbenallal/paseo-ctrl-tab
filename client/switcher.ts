// The list drawn while Ctrl is held: recent agents, the selected one highlighted.
// Plain DOM: it floats over the whole app, outside any plugin slot.

export type AgentInfo = {
  title: string;
  place: string; // "project · workspace"
  status: string;
  attention: boolean;
  lastMessageAt: number; // ms, when you last wrote to the agent (its creation if never)
};

const STYLE_ID = "paseo-ctrl-tab-style";
const CSS = `
.pct-layer { position: fixed; inset: 0; z-index: 2147483000; display: flex; align-items: center; justify-content: center; pointer-events: none; }
.pct-panel { pointer-events: auto; width: min(560px, calc(100vw - 48px)); max-height: min(560px, calc(100vh - 96px)); overflow: hidden;
  padding: 6px; border-radius: 14px; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, "Helvetica Neue", sans-serif; font-size: 13px; line-height: 1.35;
  background: var(--pct-bg); color: var(--pct-fg); border: 1px solid var(--pct-border);
  box-shadow: 0 24px 64px rgba(0,0,0,.28), 0 2px 8px rgba(0,0,0,.12); backdrop-filter: blur(24px) saturate(1.4); -webkit-backdrop-filter: blur(24px) saturate(1.4); }
.pct-head { padding: 6px 10px 8px; font-size: 11px; letter-spacing: .02em; color: var(--pct-muted); }
.pct-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 9px; cursor: default; }
.pct-row:hover { background: var(--pct-hover); }
.pct-row.pct-on { background: var(--pct-accent); color: var(--pct-accent-fg); }
.pct-row.pct-on .pct-sub, .pct-row.pct-on .pct-time { color: inherit; opacity: .78; }
.pct-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; }
.pct-running { background: #3b82f6; animation: pct-pulse 1.2s ease-in-out infinite; }
.pct-attention { background: #f59e0b; }
.pct-idle { background: transparent; box-shadow: inset 0 0 0 1px var(--pct-muted); opacity: .6; }
.pct-row.pct-on .pct-running, .pct-row.pct-on .pct-attention { box-shadow: 0 0 0 2px rgba(255,255,255,.85); }
.pct-text { flex: 1; min-width: 0; }
.pct-title, .pct-sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pct-title { font-weight: 550; }
.pct-sub { font-size: 12px; color: var(--pct-muted); margin-top: 1px; }
.pct-time { flex: none; font-size: 11px; color: var(--pct-muted); font-variant-numeric: tabular-nums; }
@keyframes pct-pulse { 50% { opacity: .35; } }
`;

const LIGHT = { bg: "rgba(250,250,251,.92)", fg: "#18181b", muted: "#71717a", border: "rgba(0,0,0,.08)", hover: "rgba(0,0,0,.04)", accent: "#2563eb", accentFg: "#fff" };
const DARK = { bg: "rgba(32,32,36,.9)", fg: "#f4f4f5", muted: "#a1a1aa", border: "rgba(255,255,255,.1)", hover: "rgba(255,255,255,.06)", accent: "#3b82f6", accentFg: "#fff" };

// Paseo's theme is not reachable from here: read the app's background colour instead.
function appIsDark() {
  let node: Element | null = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  while (node) {
    const match = getComputedStyle(node).backgroundColor.match(/[\d.]+/g);
    if (match && (match.length < 4 || Number(match[3]) > 0.5)) {
      const [r, g, b] = match.map(Number);
      return 0.299 * r + 0.587 * g + 0.114 * b < 128;
    }
    node = node.parentElement;
  }
  return matchMedia("(prefers-color-scheme: dark)").matches;
}

function ago(at: number) {
  if (!at) return "";
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / 1440)} d`;
}

function escape(text: string) {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
}

export function createSwitcher(onPick: (index: number) => void) {
  let layer: HTMLDivElement | null = null;

  // `lastUsed` gives each row its time, the one the list is sorted by.
  function render(list: string[], index: number, info: Map<string, AgentInfo>, lastUsed: (id: string) => number) {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "pct-layer";
      const colors = appIsDark() ? DARK : LIGHT;
      for (const [name, value] of Object.entries(colors)) layer.style.setProperty(`--pct-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, value);
      layer.addEventListener("mousedown", (event) => {
        const row = (event.target as Element).closest<HTMLElement>("[data-index]");
        if (!row) return;
        event.preventDefault();
        onPick(Number(row.dataset.index));
      });
      document.body.appendChild(layer);
    }
    const rows = list.map((id, i) => {
      const agent = info.get(id);
      const dot = agent?.attention ? "pct-attention" : agent?.status === "running" ? "pct-running" : "pct-idle";
      return `<div class="pct-row${i === index ? " pct-on" : ""}" data-index="${i}">
        <span class="pct-dot ${dot}"></span>
        <div class="pct-text"><div class="pct-title">${escape(agent?.title || "Agent")}</div><div class="pct-sub">${escape(agent?.place ?? "")}</div></div>
        <span class="pct-time">${i === 0 ? "current" : ago(lastUsed(id))}</span>
      </div>`;
    });
    layer.innerHTML = `<div class="pct-panel"><div class="pct-head">Recent agents</div>${rows.join("")}</div>`;
  }

  function hide() {
    layer?.remove();
    layer = null;
  }

  return { render, hide };
}
