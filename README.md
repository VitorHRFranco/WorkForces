**English** | [Português](README.pt-BR.md)

<h1 align="center">
  <img src="docs/media/banner.webp" width="100%" alt="WorkForces: the logo, a coffee mug with WF, over a pixel-art office with desks, people and robots">
</h1>

<p align="center">A 2D virtual office for teams that work with coding agents.</p>

<p align="center"><a href="https://vitorhrfranco.github.io/WorkForces/">Website and downloads</a></p>

Each person joins through the desktop app (Windows or Linux) and starts their own coding agents (Claude Code, Codex or Gemini), which run on their computer and show up as robots at their desk. Whoever walks up to the desk sees the agent's terminal live, read-only.

https://github.com/user-attachments/assets/1b773049-78a9-49f9-8ed3-e597d8cc576a

## See it in action

<table>
  <tr>
    <td width="34%"><h3>Join your team's office</h3>Type the IP and port of whoever hosts it and choose a free desk. There is no outside service in between.</td>
    <td><img src="docs/media/join.gif" alt="Joining an office by IP and port and choosing a desk"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Make the avatar yours</h3>Hair, clothes, accessories, your desk and even your robots.</td>
    <td><img src="docs/media/customize.gif" alt="Changing the avatar's hair and clothes in Customize"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Call your agents</h3>Claude, Codex or Gemini: choose a folder and the agent's robot shows up at your desk.</td>
    <td><img src="docs/media/call-agent.gif" alt="Three agents are called and their robots show up at the desk"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Talk to them in the app</h3>Every agent in one panel, with its real terminal. Type and read the answer without leaving the office.</td>
    <td><img src="docs/media/my-agents.gif" alt="The same question goes to Claude, Codex and Gemini in My agents"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Keep them organized</h3>Right-click a robot to rename or close the agent.</td>
    <td><img src="docs/media/rename.gif" alt="A robot is renamed to checkout"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Watch a teammate's agent</h3>Walk up to a desk and see the terminal live. Tokens and passwords are masked before they leave that person's computer.</td>
    <td><img src="docs/media/watch-colleague.gif" alt="The avatar walks to a teammate's desk and watches their agent, with the token masked"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Chat side by side</h3>Messages pop up in a bubble above whoever wrote them, and reactions take one click.</td>
    <td><img src="docs/media/chat.gif" alt="Two people chat and one reacts with a thumbs up"></td>
  </tr>
</table>

## Why

- **See what your team's agents are doing**, in one place, and talk in the office chat. A message pops up in a bubble above whoever wrote it, and three dots show while someone is typing; the chat keeps the history, with the date on messages from other days. Writing `@name` notifies that person, even with the chat closed or the app in the background. Clicking someone's name in the chat, or "Message" in the online panel, opens a private conversation in a chat tab, with an unread count and a new-message alert; it only works between people in the office, without a bubble above the character, and the server only keeps the last 50 messages of each conversation in memory. Inside the meeting room, the chat switches to a room tab: only people in the room read it and see the bubble, the online panel shows who's in the meeting, and the room's conversation is gone once everyone leaves. (On a custom map, the room is a rectangle object of type `room` in Tiled.)
- **Your folders stay on your computer.** The office only sees the robot and the agent's screen, and that screen is sent with tokens and passwords masked.
- **Host it yourself**, on your own computer through the app or on a server. No third-party service.

## Install

1. Download `WorkForces-Setup.exe` from [Releases](../../releases) and run it. It installs per user, without asking for administrator rights, and the app updates itself. After an update, it shows what changed, once; "What's new" on the home screen shows it again.
2. If Windows shows "Windows protected your PC" (the installer is not code-signed yet), click "More info" and "Run anyway".
3. The app opens in your Windows language (English or Portuguese); switch it with "Language" on the home screen. On first launch, Windows asks to let the app through the Firewall: allow it, so others can join an office you host. If it isn't allowed, the app asks again (with the Windows administrator prompt) each time you turn your office on; you can refuse and host anyway, but others may not be able to join.
   - **For all users** (the wizard offers it): asks for administrator rights, installs to `C:\Program Files\WorkForces`, and every automatic update asks for administrator rights too (that's Windows). If the administrator is another account, the uninstaller's "Yes" to delete the data deletes that account's data, not the data of whoever uses the app (the question shows the path).
   - Uninstalling right after closing the app may show "There are WorkForces agents open…" while this computer's office finishes closing: "Retry" fixes it.
4. To call agents, the computer needs the AI you want to use, already signed in: Claude Code (the `claude` command), Codex (`codex`) or, for Gemini, the Antigravity CLI (`agy`), which replaced Gemini CLI. It also needs Windows Terminal, which ships with Windows 11 (on Windows 10: `winget install Microsoft.WindowsTerminal`). Node.js comes with the app.

**Linux (x64):** download `WorkForces.AppImage`, make it executable (`chmod +x`) and run it; it updates itself. Everything works on Linux, calling agents included: the agent opens in a terminal you already have (GNOME Terminal, Konsole, Ptyxis, kitty, Alacritty, xterm and others are found on their own; set `WF_TERMINAL` to choose another), and it needs the AI you want to use (see step 4); if the app can't find it (npm under nvm, for example), put a link to it in `~/.local/bin`. The AppImage needs `libfuse2` on distributions that don't ship it (on Ubuntu 24.04: `sudo apt install libfuse2t64`).

## Getting started

- **Your name:** you choose it in "Customize", with your character, and it is the same in every office. Change it there and it changes in each office the next time you join.
- **Your character:** choose the body, eye color, hair (short, medium, long or tied up), clothes, hat and glasses in "Customize". The "Outfits" tab has complete sets for work, for every day and for Christmas, Halloween and Festa Junina, and one click brings back what you had on.
- **Your desk:** the "Desk" tab in "Customize" sets the desk color, the laptop color and a decoration (bromeliad or flowers). Like your character, the style is yours: the desk you take in any office shows it.
- **Your robots:** the "Robot" tab in "Customize" sets a color (8 options) and an accessory (hat, antenna, glasses, bow, headset, crown or beanie) for your agents' robots. One style for all of them, and everyone in the office sees it. "Random" only tries combinations: nothing is sent until you confirm.
- **Join an office:** on the home screen, "Join an office": type the IP and port of whoever hosts it, then a password (and the office password, if it has one). The first time, your account is created right there with your name and that password; the app remembers it.
- **Your first time in an office:** the app shows the whole office and asks you to choose a desk: hover a free one to see its area outlined in white, and click it. Only then do you actually walk in and the others see you. An office holds one person per desk (4 to 12, depending on its floor plan): when there's no free desk, it says the office is full. A desk stays with its account even while the person is offline; an admin frees it by kicking or banning the person.
- **Occupancy at a glance:** the office list and the sign-in screen show how full each office is ("6/8 desks"; with an account there, also how many people are online: "2 online · 6/8 desks"), and the list tags full offices with "Full". If an office is full and the app doesn't know your account there, it tells you right after "Continue", before asking for a password; if you already have a desk there, "I already have a desk here" lets you sign in anyway.
- **Create your own:** on the home screen, "Create office". Give it a name, choose what it looks like and pick "Host LAN" (local networks) or "Host WAN" (internet); the app chooses the port and runs the office on your computer. With "Host WAN", it also asks your router to open the port, via UPnP, PCP or NAT-PMP; if the router does not, forward the port by hand. The office stays up while the app is open, even with the window closed (in the tray). To bring your colleagues in, send them your IP and port (shown in "My office"), and the office password if you set one in "Configure".
- **Floor plan, look and floor:** when creating the office, choose the plan (Classic with 8 desks, Compact with 4, Open with 12 or Rooms with 10), the look (Corporate, Studio or Cozy) and the floor (gray or blue carpet, polished concrete, porcelain or wood), with a preview beside them. You can change them later in "My office" → "Configure": saving restarts the office, and everyone connected sees the new one without doing anything. Accounts, characters, the whiteboard and scheduled meetings stay. If someone's desk no longer exists, they move to a free one; if there are more people with a desk than desks in the new plan, the office stays as it was and says why.

## In the office

- Walk with the arrow keys or WASD. Walk up to a desk to see the terminals of that person's agents.
- **"Call agent" → Claude, Codex or Gemini** opens the folder picker; the agent starts in a terminal window in that folder (Windows Terminal on Windows), and its robot shows up at your desk, named after the folder (e.g. `Meu Projeto` → `meu-projeto`). That name is what the office sees, with the AI's logo next to the robot. An AI that isn't installed shows up greyed out ("Not found"); after installing it, click it and the app looks again, with no need to reopen. Right-click one of your agents to rename or close it. The window opens minimized, so you stay in the app and follow the agent in "My agents"; on Linux that works with xterm, kitty and xfce4-terminal, while GNOME Terminal, Konsole, Ptyxis and the others have no such option and open in front.
- **"My agents"** shows your agents and lets you type in them; visitors at your desk only watch, unless you let one of them type (below). The **History** tab shows what each local agent did today and over the previous 6 days (timeline and total working time), stored only on your computer.
- **Allow AI use:** in "My agents", "Allow AI use" shows who is at your desk right now; click a person and they can type in that agent's terminal, to pair on a task. Click again to remove permission. Everyone watching sees "bia can type in this agent". It is one person at a time, and only while they stay at your desk: walking away, leaving the office, closing your desk or removing permission ends it, and coming back doesn't bring it back. **They type on your computer, with your agent's permissions**, so only let in someone you would hand your keyboard to. Two locks guard it: the server only forwards what that person types while they watch from your desk, and the bridge on your computer checks again, before writing, that it is the person you let in, so a buggy or hostile server can't type into your agent. Up to 4096 bytes per message and 16 KB/s; the bridge log says who can type, never what was typed.
- **Voice:** talk to whoever is near you on the map; the sound fades with distance, and the meeting room's walls and each person's desk keep the conversation inside. Hold **V** to talk (with WorkForces in focus). In the bar at the bottom, the headset mutes everyone, and your microphone with it; the microphone button mutes only the microphone. In Esc → Settings → Sounds, switch to an open microphone (it starts muted every time you join), change the key, choose and test the microphone and the sound output, turn noise reduction on or off, and adjust the volume. In "N online" you see who is talking or muted, and can mute a person just for you until you close the app. Voice goes through the office's own server, which passes it only to people who can hear it and never records it. It uses the same port as the rest of the office; a WorkForces Server older than this feature needs updating to have voice.
- **Screen sharing:** in the meeting room or at your own desk, click the monitor in the bar at the bottom and choose an app's window or the whole screen. Only the people there with you see it, one screen at a time in each place, and anyone who comes in later sees it too. The rest of the office only sees a red "Live" badge next to your name. While you share, a strip on top of everything says how many people are watching and has a **Stop** button; the monitor in the bar turns green, and clicking it changes the window or the sound without stopping; leaving the room or the desk, or going Busy, stops it as well. The people there get the first image of the screen in the corner, small and blurred: one click starts watching, and a double-click on the picture opens or closes full screen. With the mouse over it, the buttons to stop watching and to go full screen are inside the frame. Whoever is sharing sees their own screen there, paused while the app is out of focus; if it would turn into an infinite mirror, because the app is on the monitor being shared, the app warns first. The app doesn't hide passwords that show up on your screen, so share a window when you can. On Windows you can also send your computer's sound: tick the box before sharing. Everything that is playing goes along, from any program, except WorkForces itself. The picture goes through the office and is never recorded: up to 1920×1080 at 15 frames per second, using at most 2 Mbps for each person watching. The host's upload target is 12 Mbps across all screens; with a lot of people, quality drops. On Linux with X11 it works as on Windows; with Wayland it is experimental: the system asks what to show, and the strip may not stay on top of other windows. A WorkForces Server older than this feature needs updating to have it.
- **Doors:** the meeting room, the lounge of the Classic plan and the rooms of the Rooms plan have doors that swing open ahead of whoever walks up and close behind them. They are optional in a custom map, and a WorkForces Server older than this feature needs updating to show them.
- **Decorating:** the owner and the admins open "Office" → "Decorate" and change the furniture with the office open: 53 pieces (plants, seats, tables and games, office furniture, pantry, wall and rugs), many in other colors and facing other ways. Drag a piece to move it, click it to turn it, change its color or remove it, and press Ctrl+Z to undo. A piece that doesn't fit, or that would close off a door or a path, turns red and says why. Everyone sees the new decoration when you save, without reloading anything, and people can sit on the sofas, chairs and beanbags you add. Desks, walls and the meeting room furniture stay with the floor plan. Only one person decorates at a time, each floor plan with each look keeps its own decoration, and "Back to original" brings back the furniture that came with the plan.
- **Meetings:** inside the meeting room, click **Start meeting**, click **Invite** and close the room. While it is closed the door turns red and only invited people can come in; nobody outside hears the conversation or reads the room's chat. Anyone already inside can stay, but can't come back without an invite. Without one, **knock on the door**: stand in front of it, or click it, and whoever is running the meeting lets you in or not; everyone in the room hears the knock. If the person who started it is away for 30 seconds, the meeting passes to whoever has been in the room longest, and an empty room opens by itself. The owner and admins can't enter without an invite, but they can end the meeting. You can also schedule meetings ahead of time in **"Office" → "Meetings"**: set the subject, date, time (in your computer's time zone), duration and guests (even if they are offline right now). Only the organizer and guests see the subject and names; everyone else sees only "Room taken". Five minutes before and when it starts, each participant gets a notice with **Go to the room** (and a system notification when the app isn't focused; while Busy it stays quiet and appears when you return if the meeting hasn't ended). Entering the room on time starts the meeting with the invites ready; guests can click **Can't make it**, and the organizer, owner and admins can cancel. The room also has a **whiteboard** (from the board on the wall or the **Board** button at the top): everyone inside can draw freehand with a pen and an eraser in four sizes, add and move sticky notes live, see each other's cursor with their name, undo their own edits and save it as a PNG image. The room's board is saved on the server; in a closed meeting it opens blank for that meeting only and disappears when the door opens or the meeting ends, bringing the previous board back. A WorkForces Server older than this feature needs updating to have meetings, the knock, scheduling and the whiteboard.
- **AI quota:** hover over your robot, or open the agent in "My agents", to see how much of the quota is left in each window and when it resets. Only you see it: it is read from the AI programs on your computer, without using any quota, and never goes to the office. In Claude it appears after the first response; with an API key there is no quota to show.
- **Agent's PR:** when the branch your agent is working on has an open pull request on GitHub, a small plate above the robot shows its number and CI (three dots: running; ✓: passed; ✕: failed). Click it to open the PR in the browser. When the whole CI ends, a notification tells you, and the app shows whether it passed or failed when you get there. Right-click the robot and **Merge PR** merges it after you confirm. Only you see it, unless you turn on "Show my PRs to coworkers" in Esc → Settings → General: then the office sees the number, the link (which has the repository name) and the CI, and a coworker can approve the PR by right-clicking your robot. It needs the [GitHub CLI](https://cli.github.com) (`gh`) installed and signed in (`gh auth login`): the app uses its login and stores no password or token. Without it, or without signing in, nothing shows up, and the option to show PRs to coworkers is locked. Coworkers don't need it to see and open your PR, only to approve it. To show PRs to coworkers, a WorkForces Server older than this feature needs updating.
- **Agent alerts:** when an agent of yours finishes its turn or stops to wait for you (a permission, a question), its robot gets a yellow "!" on your screen only, and the system shows a notification ("shop finished", "shop is waiting for you"), even with the app minimized or in the tray. Clicking it opens the agent in "My agents". For Claude, the app adds hooks just for that session, next to yours, and removes them when it ends; Codex and Gemini report their state in the terminal itself, and nothing in their settings is changed. Turn them off in Esc → Settings → General → "Agent alerts".
- **Sounds:** short sounds play when someone else joins the office, on notices (@mentions, private messages and agent alerts) and when opening or closing menus and chat; turn them off or adjust the volume in Esc → Settings.
- **Pause menu:** press Esc in the office (with nothing else open) to open the pause menu: "Continue", "Settings" and "Leave the office". The up and down arrows move between the options, and Enter picks one. It also opens from "Office" → "Menu (Esc)". If more than one computer has access to your account, Settings also shows "Computers", where you can revoke a lost one.
- **Animations:** buttons tilt when in use, menu items slide out in a cascade, and panels, dialogs and tabs slide in. This is the app's own choice, independent of the system's "reduce motion"; turn it off in Esc → Settings → Graphics → "Animations".
- **Your desk is a privacy bubble:** anyone who walks up sees its area marked on the floor, green when open and red when closed. While it is open, a conversation in there fades out just past the edge. **"Office" → "Desk: open"** toggles to "closed": nobody can come in, nobody outside hears what is said there, and your agents' terminal is hidden. Whoever is already inside stays, so you can talk in private; whoever leaves can only come back once you open it. A WorkForces Server older than this feature needs updating: with it, closing only hides the terminal.
- **"Office" → status** switches between Available and Busy; everyone sees it as a dot next to your name. **Away** is automatic: minimizing the app, closing it to the tray or not touching it for 5 minutes makes you Away, with your character faded, until you come back. While Away you still hear people who call you.
- **Busy** is for meetings: your character stops, nobody can hear or call you, and notifications stay quiet. The screen blurs and shows only a "Back to Available" button. When you return, voice goes back to how it was and a short notice sums up the mentions and messages you got. Your agents keep working.
- **"Office" → note** keeps a short note (up to 60 characters, like "at lunch, back at 2pm"). It shows as a sticky note on your desk while you are Away or Busy and disappears when you are back. It is kept for next time, until you clear it or leave the office.
- **Zoom:** the mouse wheel, or a pinch on the touchpad, zooms the map smoothly from 1× to 4× and stops wherever you leave it; **+** and **−** jump between whole sizes. Drag the map to look around without leaving your spot. **0** goes back to the normal size and to your character, and walking also brings the camera back. The app remembers the size.
- **Keys 1 to 5** on the map (or the five buttons above the chat field) show a quick reaction over your character for a few seconds: 👍 ❤️ 😂 🎉 ☕.
- **"N online"** at the top, or the Tab key, opens and closes who's here: a thumbnail of each person, how many agents they have and their status. Click a name and your character walks to that person's desk on its own, around walls and furniture (or to the person, if they have no desk); any arrow key stops the walk.
- **Nudge:** hover over a person on the map and click, or use the hand button in "N online", to call someone who is away from the app, even if they muted the sound: the taskbar icon flashes and a notification pops up. You can nudge each person once every 30 seconds, and never someone who is Busy.
- **Admins** see buttons next to each person in "N online": **Kick** (they leave right away and lose their desk, and can come back with their password), **Ban** (same, and the account can't sign in anymore), **Make admin** and **Remove admin**. Kick and ban ask for confirmation, and "Banned (N)" at the bottom lists banned accounts with **Unban**. The office **owner** (the admins in the server settings; in an office you host, your account) has an "owner" tag and can't be kicked, banned or demoted by other admins; no one can use these buttons on themselves. Everyone sees "owner" and "admin" next to those names.
- **Choose a desk:** click a free desk and confirm to take it; your old desk becomes free and your agents move with you. Someone else's desk can't be taken.
- Closing the app does not close the agents.

## Host with the WorkForces Server

To keep an office always on without depending on anyone's computer, run the **WorkForces Server** on any Windows or Linux machine (a home server, a VPS):

1. Download `WorkForces-Server-windows-x64.zip`, `WorkForces-Server-linux-x64.tar.gz` or `WorkForces-Server-linux-arm64.tar.gz` from [Releases](../../releases) and extract it. The x64 ones are for 64-bit x86 machines; the arm64 one is for 64-bit ARM Linux, such as an ARM cloud VM or a Raspberry Pi with a 64-bit system. On Linux, you need a glibc distribution (Ubuntu, Debian, Fedora…; not Alpine).
2. Run `start.cmd` (Windows) or `./start.sh` (Linux). Node.js comes inside. The first run creates `server.json`.
3. Open the port (default 4600, TCP) on the firewall and, for people outside your network, forward it on the router.
4. Edit `server.json` to set the office name, the port, the office password, the admins, the floor plan (`plan`), the look (`look`) and the floor (`floor`), and restart. In the server window you can type `op`, `deop`, `kick`, `ban`, `unban`, `password` and `stop` (`help` lists them); `op` makes an owner, and `kick` also revokes the access of the person's computers and frees their desk. The `README.txt` inside explains each field.

People join from the app with "Join an office", the server's IP and port. The server uses its own certificate; the app trusts it on the first connection.

## Development

You need Node 22.12 or newer and pnpm 12 (`npm install -g pnpm@12.11.2`).

```bash
pnpm install
pnpm build
pnpm test
pnpm app      # opens the app from the build
```

- `pnpm e2e` (Electron and Playwright) runs in CI; `pnpm demo` records the demo session and `pnpm demo:gifs` turns it into this README's GIFs (needs Python with Pillow, NumPy and imageio-ffmpeg; best on a computer with a graphics card).
- The art comes from [LPC Revised](https://github.com/ElizaWy/LPC) and [LPC Universal](https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator) and is generated by `tools/art/build_art.py`.
- **Releasing:** set `version` in `packages/app/package.json`, write what's new in `packages/protocol/src/news.ts` (a test fails without it), commit, then `git tag vX.Y.Z` (it must equal that version, or the release fails) and `git push origin vX.Y.Z`. The "Instalador" workflow builds a draft release; publish it on GitHub, and only then do installed apps update.

## License

Source-available, not open source: [PolyForm Internal Use 1.0.0](LICENSE). Anyone, person or company, can use WorkForces in their own work, including commercially, for internal use; redistributing it is not allowed. The LPC art stays under OGA-BY 3.0 or CC0, credited in [`assets/CREDITS.md`](assets/CREDITS.md).
