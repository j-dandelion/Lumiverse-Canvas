# 🖌️ Canvas
Convenient tweaks and shortcuts to enhance your Lumiverse UI! More at your fingertips: spend less time hunting for the right tab and going in and out of settings.

🔧 Everything is optional, toggle each behavior

🎨 Faithful to the vanilla Lumiverse UI and theme system 

(If you have custom CSS it might need some adjusting. See `docs/custom-css.md`) 

## Features included so far
- **Drag to resize panels**: Drag sidebar/drawer panel edges to resize them
- **Smoother chat centering**: Keep the chat smoothly centered as drawers open and close, in sync with Lumiverse's "Center chat when the sidebar is open"
- **Second drawer**: Add a second sidebar drawer, move tabs between drawers freely (right click tab -> click move, or enable drag and drop in Canvas settings)
- **Tabs along screen edge**: Move tab buttons to the other side of the drawer panel
- **Taskbar mode**: *pin* the tab buttons along the screen edge - only the panel opens and closes (slide on Sides, a rail bloom on Top/Bottom). This means you can open a specific tab at any time without opening the drawer first
- **Drag and drop tabs**: Drag and drop tabs to rearrange them without having to open the "Configure Tabs" menu
- **Drawers on top/bottom**: Pin the tab strips to the top or bottom screen edge, with a draggable split between the two drawers
- **"Configure Tabs" menu expansion**: Allows customizing tab layout for both single-drawer and dual-drawer mode, all in one place
- **Hide drawer open/close buttons** setting: They're a bit redundant in taskbar mode, so you have the option to hide them
- **Slash commands**: `/select-all`, `/select 10-40`, `/newchat`, `/persona`, more coming soon. Suggestion and autocomplete system. Focused on performance

## Lumiverse branch compatibility

- Canvas `main` is intended for Lumiverse `main`.
- Canvas `staging` is intended for Lumiverse `staging`.

Choose the matching Canvas branch when installing or switching Canvas in Lumiverse's Spindle panel. If installation is left on **Default**, Spindle uses the Canvas repository's default branch (`main`). Lumiverse staging users should select Canvas `staging` explicitly. See the [compatibility guide](docs/compatibility.md) for agent workflow and testing rules.

## Coming soon™
- Change size of tabs easily
- Advanced theme options, like controls for custom sizing/layout of chat message elements and a bunch of other CSS variables
- Tweaks for mobile UI (help me think of some!)

## Screenshots
<img width="1919" height="929" alt="Screenshot From 2026-06-01 03-06-37" src="https://github.com/user-attachments/assets/69822f12-3c55-453e-8538-2bf502477202" />
<img width="1919" height="929" alt="Screenshot From 2026-06-01 03-07-18" src="https://github.com/user-attachments/assets/78fd76a9-6b8f-4a8e-bff5-dd2886656b5f" />

## License

Canvas-authored code is licensed under the MIT License; see [LICENSE](LICENSE). Preact code included in the frontend bundle retains its separate notice in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

Canvas is an independent, unofficial extension designed to interoperate with Lumiverse. It is not affiliated with, endorsed by, or supported by the Lumiverse project or its licensors.
