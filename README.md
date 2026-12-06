# 🖌️ Canvas
Convenient tweaks and shortcuts to enhance your Lumiverse UI! More at your fingertips: spend less time hunting for the right tab and going in and out of settings.

🔧 Everything is optional, toggle each behavior

🎨 Faithful to the vanilla Lumiverse UI and theme system 

(If you have custom CSS it might need some adjusting. See `docs/custom-css.md`) 

## Features

- **Second drawer**: Add a second sidebar drawer, move tabs between drawers freely
- **Tabs along screen edge**: Move tab buttons to the other side of the drawer panel
- **Taskbar mode**: *pin* the tab buttons along the screen edge - only the panel slides in and out. This means you can open a specific tab at any time without opening the drawer first. You can also close the panel by clicking the active tab.
- **OS Mode**: Add a launcher/start menu and make drawer tabs more like windows you can minimize or close (similar to an operating system)
- **Drag and drop drawer tabs**: Drag and drop tabs to rearrange them without having to open "Configure Tabs" menu (requires taskbar or OS mode)
- **"Configure Tabs" menu expansion**: Allows customizing tab layout for both single-drawer and dual-drawer mode, all in one place
- **Hide drawer open/close buttons** setting: They're a bit redundant in taskbar mode, so you have the option to hide them
- **Smoother chat centering**: Centers the chat in the visible area with a smooth animation.

## Screenshots
(Check out the layout of the tabs / drawers / taskbars)

<img height="258" alt="1-start" src="https://github.com/user-attachments/assets/6afc1fe3-3ae1-48fb-95c3-a37ca0fb3b3c" /> <img height="258" alt="2-bottom-task-bar" src="https://github.com/user-attachments/assets/84b9c939-64d8-4092-a391-749c7263c9ad" />
<img height="302" alt="3-top-task-bar" src="https://github.com/user-attachments/assets/cfc0e930-6195-43ef-8bd5-6f446edbf21b" /> <img height="302" alt="4-sides-task-bar" src="https://github.com/user-attachments/assets/e66649a0-dab8-4c59-9fec-d16cd3071eea" />

## Lumiverse branch compatibility

- Canvas `main` is intended for Lumiverse `main`.
- Canvas `staging` is intended for Lumiverse `staging`.

Choose the matching Canvas branch when installing or switching Canvas in Lumiverse's extensions tab. If installation is left on **Default**, Lumiverse uses the Canvas repository's default branch (`main`). Lumiverse staging users should select Canvas `staging` explicitly. See the [compatibility guide](docs/compatibility.md) for agent workflow and testing rules.

## License

Canvas-authored code is licensed under the MIT License; see [LICENSE](LICENSE). Preact code included in the frontend bundle retains its separate notice in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

Canvas is an independent, unofficial extension designed to interoperate with Lumiverse. It is not affiliated with, endorsed by, or supported by the Lumiverse project or its licensors.
