import { nameKeyOf } from "./accounts/users.js";
import type { ServerJson } from "./dedicated-config.js";
import type { WorkforcesServer } from "./server.js";

export interface ConsoleDeps {
  server: WorkforcesServer;
  /** O `server.json` em memória: o console muda e manda gravar só os campos que mudou. */
  json: ServerJson;
  save(patch: Partial<ServerJson>): void;
  stop(): Promise<void>;
}

export const CONSOLE_HELP = [
  "commands:",
  "  op <name>          make an account an owner (an admin no other admin can change)",
  "  deop <name>        remove owner",
  "  kick <name>        drop the person's connections, sessions and bridge tokens and free the desk (they can log in again)",
  "  ban <name>         kick and disable the account (they can't log in)",
  "  unban <name>       enable a banned account again, without a desk",
  "  password <new>     set the office password (asked only to create an account); in quotes, kept as typed: password \"off\"",
  "  password off       remove the office password",
  "  stop               shut the server down",
  "  help               this list",
].join("\n");

/** Uma linha digitada no console do servidor dedicado (#45). `exit`: o processo sai com esse código depois da resposta. */
export async function runConsoleCommand(line: string, deps: ConsoleDeps): Promise<{ reply: string; exit?: number }> {
  const trimmed = line.trim();
  const command = trimmed.split(/\s+/, 1)[0] ?? "";
  /** O resto da linha como foi digitado: a senha guarda espaços repetidos. */
  const raw = trimmed.slice(command.length).trim();
  const arg = raw.replace(/\s+/g, " ");
  const { server, json } = deps;
  const office = server.ctx.office;
  /** O `op`/`deop` muda quem é dono: quem está online passa a aparecer com o papel novo (#71). */
  const refreshRole = (name: string) => {
    const user = server.accounts.users.byNameIncludingDisabled(name);
    if (user && !user.disabled) server.admin.refreshRole(user.id);
  };
  /** Grava o `server.json`; se falhar, a mudança vale mesmo assim e a resposta avisa. */
  const persist = (reply: string, patch: Partial<ServerJson>): { reply: string } => {
    try {
      deps.save(patch);
      return { reply };
    } catch (error) {
      return { reply: `${reply} (couldn't save server.json: ${(error as Error).message})` };
    }
  };
  switch (command.toLowerCase()) {
    case "":
      return { reply: "" };
    case "help":
      return { reply: CONSOLE_HELP };
    case "op": {
      if (!arg) return { reply: "usage: op <name>" };
      office.admins.add(nameKeyOf(arg));
      if (!json.admins.some((name) => nameKeyOf(name) === nameKeyOf(arg))) json.admins.push(arg);
      refreshRole(arg);
      // O dono é reconhecido pelo nome: sem conta ainda, quem a criar primeiro com esse nome vira dono (#71).
      const note = server.accounts.users.byNameIncludingDisabled(arg) ? "" : " (no account yet: whoever creates it first becomes the owner)";
      return persist(`${arg} is now an owner${note}`, { admins: json.admins });
    }
    case "deop": {
      if (!arg) return { reply: "usage: deop <name>" };
      office.admins.delete(nameKeyOf(arg));
      json.admins = json.admins.filter((name) => nameKeyOf(name) !== nameKeyOf(arg));
      refreshRole(arg);
      return persist(`${arg} is no longer an owner`, { admins: json.admins });
    }
    case "kick": {
      if (!arg) return { reply: "usage: kick <name>" };
      const user = server.accounts.users.byNameIncludingDisabled(arg);
      if (!user) return { reply: `no account named ${arg}` };
      // O mesmo kick do app (#71): também revoga os tokens da ponte e libera a mesa.
      server.admin.kick(user.id);
      return { reply: `kicked ${user.name}` };
    }
    case "ban":
    case "unban": {
      const verb = command.toLowerCase();
      if (!arg) return { reply: `usage: ${verb} <name>` };
      const user = server.accounts.users.byNameIncludingDisabled(arg);
      if (!user) return { reply: `no account named ${arg}` };
      // Dono banido ficaria em "Banidos" com um "Desbanir" que o app recusa: primeiro deop.
      if (verb === "ban" && user.isOwner) return { reply: `${user.name} is an owner: deop them first` };
      if (verb === "ban") server.admin.ban(user.id);
      else server.admin.unban(user.id);
      return { reply: `${verb}ned ${user.name}` };
    }
    case "password": {
      if (!raw) return { reply: "usage: password <new> | password off" };
      if (raw.toLowerCase() === "off") {
        office.officePassword = null;
        json.officePassword = null;
        return persist("office password removed", { officePassword: null });
      }
      // Entre aspas, vale o que está dentro: assim dá para definir a palavra "off" como senha.
      const password = raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
      if (!password) return { reply: "usage: password <new> | password off" };
      if (password.length > 200) return { reply: "the office password must have up to 200 characters" };
      office.officePassword = password;
      json.officePassword = password;
      return persist("office password changed", { officePassword: password });
    }
    case "stop":
      await deps.stop();
      return { reply: "stopping", exit: 0 };
    default:
      return { reply: "unknown command; type help" };
  }
}
