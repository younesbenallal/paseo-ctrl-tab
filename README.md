# Ctrl+Tab for Paseo

A [Paseo](https://paseo.sh) plugin: Ctrl+Tab switches between your recently viewed agents, across workspaces and projects, with a list of recent agents while Ctrl is held.

![The recent agents list](assets/switcher-light.png)

- **Ctrl+Tab**: select the next agent in the list (hold Ctrl and press Tab again to go further back)
- **Ctrl+Shift+Tab**: select the previous one
- **Release Ctrl** or click a row: open the selected agent
- **Escape** while Ctrl is held: close the list without switching

The history lives in the app's local storage. Desktop and web only; requires Paseo 0.18 or later.

## Development

```sh
npm install
npm run typecheck
paseo plugin install /path/to/paseo-ctrl-tab   # runs from the folder; `paseo plugin reload paseo-ctrl-tab` after an edit
```

How it knows which agent is on screen: the plugin SDK gives the focused composer but not its agent id, so the plugin compares the focused composer with each agent's composer (Paseo returns the same object for both).

MIT license.
