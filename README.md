**English** | [Português](README.pt-BR.md)

<h1 align="center">
  <img src="docs/media/banner.webp" width="100%" alt="WorkForces: the logo, a coffee mug with WF, over a pixel-art office with desks, people and robots">
</h1>

<p align="center">A 2D virtual office for teams that work with coding agents.</p>

<p align="center"><a href="https://vitorhrfranco.github.io/WorkForces/">Website and downloads</a> | <a href="docs/guide.md">Guide</a></p>

Each person joins through the desktop app (Windows or Linux) and starts their own coding agents (Claude Code, Codex or Gemini), which run on their computer and show up as robots at their desk. Whoever walks up to the desk sees the agent's terminal live, read-only.

https://github.com/user-attachments/assets/5d30ed8d-8d6e-43e7-ab30-0c750d3c72e2

## What you can do

- **Call your agents.** Claude Code, Codex or Gemini, each in the folder you choose. You talk to all of them in one panel, with the real terminal.
- **Know when they need you.** The robot gets a "!" and your system shows a notification. A plate above the robot shows the pull request and its CI.
- **Work side by side.** Walk up to a desk and watch that person's agent live, or let someone type in yours.
- **Talk.** Voice that fades with distance, chat, private messages and quick reactions.
- **Meet.** A meeting room with a door to knock on, scheduled meetings, a shared whiteboard and screen sharing.
- **Stay focused.** Go Busy and nobody can call you, or close your desk and nobody can come in.
- **Make it yours.** Your character, your desk and your robots. For the office, four floor plans, three looks and furniture you can rearrange.

**Your folders stay on your computer:** the office only sees the robot and the agent's screen, sent with tokens and passwords masked. And there is no outside service: the office runs on the computer of whoever hosts it.

## See it in action

<table>
  <tr>
    <td width="34%"><h3>Call your agents</h3>Claude, Codex or Gemini: choose a folder and the agent's robot shows up at your desk.</td>
    <td><img src="docs/media/call-agent.gif" alt="Three agents are called and their robots show up at the desk"></td>
  </tr>
  <tr>
    <td width="34%"><h3>Talk to them in the app</h3>Every agent in one panel, with its real terminal. Type and read the answer without leaving the office.</td>
    <td><img src="docs/media/my-agents.gif" alt="The same question goes to Claude, Codex and Gemini in My agents"></td>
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

## Install

**Windows:** download `WorkForces-Setup.exe` from [Releases](../../releases) and run it. If Windows shows "Windows protected your PC" (the installer is not code-signed yet), click "More info" and "Run anyway". When it asks about the Firewall, allow the app, so others can join an office you host.

**Linux (x64):** download `WorkForces.AppImage`, make it executable (`chmod +x`) and run it. It needs `libfuse2` (on Ubuntu 24.04: `sudo apt install libfuse2t64`).

The app updates itself. To call agents, you need the AI you want to use installed and signed in: Claude Code (`claude`), Codex (`codex`) or, for Gemini, the Antigravity CLI (`agy`). On Windows 10, also install Windows Terminal: `winget install Microsoft.WindowsTerminal`.

## Getting started

1. **Enter an office.** Click "Join an office" and type the IP and port of whoever hosts it, or "Create office" to host one on your computer.
2. **Choose a free desk.** It stays yours in that office.
3. **Call an agent.** Click "Call agent", choose the AI and a folder, and its robot shows up at your desk.

Walk with the arrow keys or WASD, hold **V** to talk and press **Esc** for the menu. The [guide](docs/guide.md) explains everything else.

## An office that is always on

Run the **WorkForces Server** on any Windows or Linux machine, at home or on a VPS. Download it from [Releases](../../releases), extract it, run `start.cmd` (Windows) or `./start.sh` (Linux) and open port 4600 (TCP). The [guide](docs/guide.md#host-with-the-workforces-server) has the settings.

## Development

You need Node 22.12 or newer and pnpm 12 (`npm install -g pnpm@12.11.2`).

```bash
pnpm install
pnpm build
pnpm test
pnpm app      # opens the app from the build
```

The [guide](docs/guide.md#development) covers the demos, the art and releases.

## License

Source-available, not open source: [PolyForm Internal Use 1.0.0](LICENSE). Anyone, person or company, can use WorkForces in their own work, including commercially, for internal use; redistributing it is not allowed. The LPC art stays under OGA-BY 3.0 or CC0, credited in [`assets/CREDITS.md`](assets/CREDITS.md).
