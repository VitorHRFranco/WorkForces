import type { SiteText } from "./type.ts";

export const en: SiteText = {
  lang: "en",
  title: "WorkForces: an office for your team and its agents",
  description: "A 2D office where your team works next to its coding agents. Call Claude, Codex or Gemini to your desk and watch your teammates' agents live. For Windows and Linux.",
  nav: { label: "On this page", demos: "Demos", how: "How it works", host: "Hosting", install: "Install", questions: "Questions" },
  other: { label: "Português", lang: "pt-BR" },
  hero: {
    title: "An office for your team and its agents",
    lead: "Call Claude, Codex or Gemini to your desk and watch live what your teammates' agents are doing.",
    imageAlt: "The WorkForces office in pixel art: two people at their desks, one of them with three agent robots",
  },
  download: {
    windows: "Download for Windows",
    linux: "Download for Linux",
    other: "See the downloads",
    otherNote: "for Windows and Linux",
    alsoWindows: "Windows version",
    alsoLinux: "Linux version",
    all: "All downloads",
    version: (version, size) => `version ${version}, ${size}`,
  },
  demos: {
    title: "A day at the office",
    scenes: {
      join: { tab: "Join the office", text: "Type the IP and port of whoever hosts it and pick a free desk." },
      customize: { tab: "Customize", text: "Hair, clothes, accessories, your desk and even your robots." },
      "call-agent": { tab: "Call your agents", text: "Pick Claude, Codex or Gemini and a folder. The agent's robot shows up at your desk." },
      "my-agents": { tab: "Talk to them", text: "All your agents in one panel, with the real terminal. Type and read the answer without leaving the office." },
      rename: { tab: "Rename or delete", text: "Right-click one of your robots to give it another name or send it away." },
      "watch-colleague": { tab: "Watch a teammate's agent", text: "Walk up to a desk and see the terminal live. Tokens and passwords are masked before they leave that person's computer." },
      chat: { tab: "Chat", text: "Your message shows up in a bubble above your character, and reacting takes one click." },
    },
  },
  tour: { title: "The whole tour in two minutes", text: "From joining the office to the end of the day, with sound." },
  how: {
    title: "How it works",
    items: [
      { title: "Agents run on your computer", text: '"Call agent" opens Claude Code, Codex or Antigravity (for Gemini) in a terminal, in the folder you pick. Your files stay where they are: the office only sees the robot and the agent\'s screen.' },
      { title: "You know when they need you", text: 'When an agent finishes or stops to ask you something, its robot gets a "!" and your system shows a notification. Click it to open the agent in "My agents".' },
      { title: "Talk to whoever is nearby", text: "Walk up to someone and hold V to talk. The sound fades with distance, and what is said in the meeting room stays there. Voice goes through the office itself and is never recorded." },
      { title: "Secrets are masked at the source", text: "Tokens and passwords are covered on your computer before the screen goes to the office. You can also close your desk, and nobody sees your terminals." },
      { title: "The office belongs to whoever hosts it", text: "It runs on that person's computer, and people connect straight to it. There is no outside service and no sign-up on a website." },
    ],
  },
  host: {
    title: "Host it yourself",
    ways: [
      {
        title: "From the app",
        text: [
          'Click "Create office" and choose "Host LAN" for your local network or "Host WAN" for people over the internet.',
          "Send your IP and port to the team. The office stays up while the app is open, even in the tray.",
        ],
      },
      {
        title: "With WorkForces Server",
        text: [
          "For an office that is always on, run the server on any Windows or Linux machine, at home or on a VPS.",
          "Extract it, run `start.cmd` or `./start.sh` and open port 4600 in the firewall. Node.js comes with it.",
        ],
      },
    ],
  },
  install: {
    title: "Install",
    files: {
      windows: "WorkForces for Windows",
      linux: "WorkForces for Linux",
      "server-windows": "WorkForces Server for Windows",
      "server-linux": "WorkForces Server for Linux",
      "server-linux-arm64": "WorkForces Server for Linux ARM64",
    },
    windows: [
      "Run the installer. It doesn't ask for administrator rights, and the app updates itself.",
      'If "Windows protected your PC" shows up, click "More info" and "Run anyway". The installer isn\'t signed.',
      "Agents open in Windows Terminal, which comes with Windows 11. On Windows 10: `winget install Microsoft.WindowsTerminal`.",
    ],
    linux: [
      "Make the AppImage executable with `chmod +x` and run it. It updates itself.",
      "If your distribution doesn't have `libfuse2`, install it. On Ubuntu 24.04: `sudo apt install libfuse2t64`.",
      "Agents open in the terminal you already have.",
    ],
    ai: {
      title: "To call agents",
      text: [
        "Install the AI you use and sign in to it: Claude Code (`claude`), Codex (`codex`) or Antigravity (`agy`, for Gemini).",
        "You can join the office and watch your teammates without any of them.",
      ],
    },
  },
  questions: {
    title: "Questions",
    items: [
      { q: "Is it free?", a: "Yes, including for internal use at companies. The license doesn't allow redistributing the app." },
      { q: "Does WorkForces charge for the AI?", a: "No. The agents use the accounts you already have with Claude, Codex or Gemini." },
      { q: "Can a teammate type in my agent?", a: "Only if you allow it, one person at a time, while they are at your desk. They type with your agent's permissions, so allow only people you would let use your keyboard." },
      { q: "How many people fit in an office?", a: "One per desk. The default map has eight." },
      { q: "Is there a version for Mac or phones?", a: "No. The app is for Windows and Linux, on 64-bit x86 computers." },
    ],
  },
  footer: { source: "WorkForces on GitHub", license: "License", art: "Art credits (LPC Revised, OGA-BY 3.0)", fonts: "Fonts: Fredoka, Patrick Hand and JetBrains Mono (OFL)" },
};
