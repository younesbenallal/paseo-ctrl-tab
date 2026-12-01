import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import { createSwitcher, type AgentInfo } from "./client/switcher";

const MAX_RECENT = 50;
const MAX_SHOWN = 10;

// Ctrl+Tab: switch between recently viewed agents, like Ctrl+Tab in Claude desktop.
// While Ctrl is held a list of recent agents shows over the app and each Tab selects
// the next one; Ctrl+Shift+Tab goes back up. Releasing Ctrl opens the selected agent,
// a click opens its row, Escape closes the list without switching.
export default function contribute(client: PluginClientContext) {
  if (Platform.OS !== "web") return () => {};

  // When each agent was last on screen (ms), kept across reloads of the app.
  const STORAGE_KEY = "paseo-ctrl-tab:viewed";
  let viewed: Record<string, number> = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
  let current: string | null = null; // the agent on screen
  let known: string[] = []; // every agent of the host, to name the one on screen
  const info = new Map<string, AgentInfo>();
  // Sub-agents and background helpers. Their parent writes to them, so their last message says
  // nothing about you: they appear only once you have opened them, sorted by that visit.
  const helpers = new Set<string>();
  let lastFocused: unknown = null;
  let cycle: { list: string[]; index: number } | null = null;
  let navigation = Promise.resolve();
  let paused = false;

  const composerOf = (agentId: string) => client.composers({ agentId })[0];
  let savedAt = 0;
  // Called while the agent stays on screen too: its time is when you last saw it, not when you arrived.
  const remember = (id: string) => {
    const now = Date.now();
    viewed[id] = now;
    if (id === current && now - savedAt < 5000) return;
    current = id;
    savedAt = now;
    viewed = Object.fromEntries(Object.entries(viewed).sort((a, b) => b[1] - a[1]).slice(0, MAX_RECENT));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(viewed));
  };
  // One clock for sorting and for the time shown: the last time you viewed the agent
  // or wrote to it, whichever is later (a message can come from another device).
  const lastUsed = (id: string) =>
    helpers.has(id) ? (viewed[id] ?? 0) : Math.max(viewed[id] ?? 0, info.get(id)?.lastMessageAt ?? 0);
  // The agent on screen first, then every other agent by `lastUsed`.
  function candidates() {
    const others = [...new Set([...Object.keys(viewed), ...known])]
      .filter((id) => id !== current && (!helpers.has(id) || viewed[id]))
      .sort((a, b) => lastUsed(b) - lastUsed(a));
    const list: string[] = [];
    for (const id of current ? [current, ...others] : others) {
      if (list.length === MAX_SHOWN) break;
      if (composerOf(id)) list.push(id);
    }
    return list;
  }
  const switcher = createSwitcher((index) => {
    if (!cycle) return;
    finish(cycle.list[index]);
  });

  async function refreshKnown() {
    const result = await client.paseo.agents.list({ sort: [{ key: "updated_at", direction: "desc" }], page: { limit: 200 } });
    known = result.entries.map((entry) => entry.agent.id);
    for (const { agent, project } of result.entries) {
      if (agent.labels?.["paseo.parent-agent-id"] || ("background" in agent && agent.background)) helpers.add(agent.id);
      info.set(agent.id, {
        title: agent.title ?? "",
        place: [project?.projectName, project?.workspaceName].filter(Boolean).join(" · "),
        status: agent.status,
        attention: agent.requiresAttention ?? false,
        lastMessageAt: Date.parse(agent.lastUserMessageAt ?? agent.createdAt),
      });
    }
    if (cycle) switcher.render(cycle.list, cycle.index, info, lastUsed);
  }

  // Paseo hands out one composer object per agent state, the same one for
  // `{ focused: true }` and for `{ agentId }`: matching them names the agent on screen.
  function trackFocus() {
    if (cycle || paused) return;
    const focused = client.composers({ focused: true })[0];
    if (!focused) return;
    if (focused === lastFocused) {
      if (current) remember(current);
      return;
    }
    const id = [...Object.keys(viewed), ...known].find((candidate) => composerOf(candidate) === focused);
    if (!id) {
      void refreshKnown().catch(() => {});
      return;
    }
    lastFocused = focused;
    remember(id);
  }

  function cancel() {
    cycle = null;
    switcher.hide();
  }

  function finish(id: string) {
    cancel();
    const composer = composerOf(id);
    if (composer) navigation = composer.focus().catch(() => {});
    remember(id);
    // Track again once the last switch has landed, so the agent we left is not recorded on top.
    paused = true;
    void navigation.then(() => {
      paused = false;
      lastFocused = null;
    });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (cycle && event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
      return;
    }
    if (event.key !== "Tab" || !event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!cycle) {
      trackFocus();
      const list = candidates();
      if (list.length < 2) return;
      cycle = { list, index: 0 };
      void refreshKnown().catch(() => {}); // fresh titles and states for the list
    }
    const count = cycle.list.length;
    cycle.index = (cycle.index + (event.shiftKey ? -1 : 1) + count) % count;
    switcher.render(cycle.list, cycle.index, info, lastUsed);
  }

  function onKeyUp(event: KeyboardEvent) {
    if (cycle && event.key === "Control") finish(cycle.list[cycle.index]);
  }

  function onBlur() {
    if (cycle) cancel();
  }

  void refreshKnown().catch(() => {});
  const timer = window.setInterval(trackFocus, 300);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("blur", onBlur);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("blur", onBlur);
    switcher.hide();
  };
}
