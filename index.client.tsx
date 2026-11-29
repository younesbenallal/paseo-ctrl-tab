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

  // Agent ids, most recently viewed first. Kept across reloads of the app.
  const STORAGE_KEY = "paseo-ctrl-tab:recent";
  let recent: string[] = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
  let known: string[] = []; // every agent of the host, to name the one on screen
  const info = new Map<string, AgentInfo>();
  let lastFocused: unknown = null;
  let cycle: { list: string[]; index: number } | null = null;
  let navigation = Promise.resolve();
  let paused = false;

  const composerOf = (agentId: string) => client.composers({ agentId })[0];
  const remember = (id: string) => {
    recent = [id, ...recent.filter((other) => other !== id)].slice(0, MAX_RECENT);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(recent));
  };
  // The viewed agents first, then the others by the last message you sent them.
  function candidates() {
    const others = known
      .filter((id) => !recent.includes(id))
      .sort((a, b) => (info.get(b)?.activeAt ?? "").localeCompare(info.get(a)?.activeAt ?? ""));
    const list: string[] = [];
    for (const id of [...recent, ...others]) {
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
      info.set(agent.id, {
        title: agent.title ?? "",
        place: [project?.projectName, project?.workspaceName].filter(Boolean).join(" · "),
        status: agent.status,
        attention: agent.requiresAttention ?? false,
        activeAt: agent.lastUserMessageAt ?? agent.updatedAt,
      });
    }
    if (cycle) switcher.render(cycle.list, cycle.index, info);
  }

  // Paseo hands out one composer object per agent state, the same one for
  // `{ focused: true }` and for `{ agentId }`: matching them names the agent on screen.
  function trackFocus() {
    if (cycle || paused) return;
    const focused = client.composers({ focused: true })[0];
    if (!focused || focused === lastFocused) return;
    const id = [...recent, ...known].find((candidate) => composerOf(candidate) === focused);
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
    switcher.render(cycle.list, cycle.index, info);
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
