import { mainLog, withReason } from "../log/main-log.js";

/**
 * Quem serve um named pipe é do mesmo usuário do Windows que o app? (#18) Num computador com várias contas, outra conta
 * pode criar um pipe com o nome de um agente que acabou (com o app fechado) antes da próxima abertura. O app só adota o
 * canal se o processo que o serve tem o mesmo SID do app.
 */
export type PipeOwner = "mine" | "other" | "busy" | "missing";

interface Win32 {
  owner(path: string): PipeOwner;
}

const GENERIC_READ = 0x80000000;
const OPEN_EXISTING = 3;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const TOKEN_QUERY = 0x0008;
/** TOKEN_INFORMATION_CLASS.TokenUser */
const TOKEN_USER = 1;
const ERROR_FILE_NOT_FOUND = 2;
const ERROR_PIPE_BUSY = 231;
/** O TOKEN_USER cabe com folga: um ponteiro, os atributos e um SID (no máximo 68 bytes). */
const TOKEN_BUFFER = 256;

let loaded: Promise<Win32> | null = null;

function win32(): Promise<Win32> {
  loaded ??= load();
  return loaded;
}

async function load(): Promise<Win32> {
  const { default: koffi } = await import("koffi");
  const kernel32 = koffi.load("kernel32.dll");
  const advapi32 = koffi.load("advapi32.dll");
  const CreateFileW = kernel32.func("void * __stdcall CreateFileW(str16 lpFileName, uint32_t dwDesiredAccess, uint32_t dwShareMode, void *lpSecurityAttributes, uint32_t dwCreationDisposition, uint32_t dwFlagsAndAttributes, void *hTemplateFile)");
  const GetNamedPipeServerProcessId = kernel32.func("int __stdcall GetNamedPipeServerProcessId(void *Pipe, _Out_ uint32_t *ServerProcessId)");
  const OpenProcess = kernel32.func("void * __stdcall OpenProcess(uint32_t dwDesiredAccess, int bInheritHandle, uint32_t dwProcessId)");
  const GetCurrentProcess = kernel32.func("void * __stdcall GetCurrentProcess()");
  const CloseHandle = kernel32.func("int __stdcall CloseHandle(void *hObject)");
  const GetLastError = kernel32.func("uint32_t __stdcall GetLastError()");
  const OpenProcessToken = advapi32.func("int __stdcall OpenProcessToken(void *ProcessHandle, uint32_t DesiredAccess, _Out_ void **TokenHandle)");
  const GetTokenInformation = advapi32.func("int __stdcall GetTokenInformation(void *TokenHandle, int TokenInformationClass, _Out_ uint8_t *TokenInformation, uint32_t TokenInformationLength, _Out_ uint32_t *ReturnLength)");
  const EqualSid = advapi32.func("int __stdcall EqualSid(void *pSid1, void *pSid2)");

  const INVALID = BigInt.asUintN(64, -1n);
  const invalid = (handle: unknown): boolean => handle === null || koffi.address(handle) === 0n || BigInt.asUintN(64, koffi.address(handle)) === INVALID;

  /** O TOKEN_USER do processo, no buffer devolvido: o primeiro campo é o ponteiro para o SID (dentro do mesmo buffer). */
  const tokenUser = (process: unknown): Buffer | null => {
    const token: unknown[] = [null];
    if (!OpenProcessToken(process, TOKEN_QUERY, token)) return null;
    try {
      const buffer = Buffer.alloc(TOKEN_BUFFER);
      const length = new Uint32Array(1);
      return GetTokenInformation(token[0], TOKEN_USER, buffer, buffer.length, length) ? buffer : null;
    } finally {
      CloseHandle(token[0]);
    }
  };
  const sidOf = (buffer: Buffer): unknown => koffi.decode(buffer, "void *");

  const mine = tokenUser(GetCurrentProcess());
  if (!mine) throw new Error("não consegui ler o usuário deste processo");

  return {
    owner(path) {
      const pipe = CreateFileW(path, GENERIC_READ, 0, null, OPEN_EXISTING, 0, null);
      if (invalid(pipe)) {
        const error = GetLastError();
        if (error === ERROR_PIPE_BUSY) return "busy";
        return error === ERROR_FILE_NOT_FOUND ? "missing" : "other";
      }
      try {
        const pid = new Uint32Array(1);
        if (!GetNamedPipeServerProcessId(pipe, pid)) return "other";
        const server = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid[0]!);
        // O processo de outra conta, sem ser admin, nem abre: não é deste usuário.
        if (invalid(server)) return "other";
        try {
          const theirs = tokenUser(server);
          return theirs !== null && EqualSid(sidOf(theirs), sidOf(mine)) ? "mine" : "other";
        } finally {
          CloseHandle(server);
        }
      } finally {
        CloseHandle(pipe);
      }
    },
  };
}

let warned = false;

/**
 * O dono do pipe em `path`. Sem o koffi (não deveria acontecer: o app instalado o carrega ao abrir), a conferência não
 * acontece e vale "mine", com um aviso no log uma vez: travar todos os agentes seria pior que perder esta camada extra.
 */
export async function pipeOwner(path: string): Promise<PipeOwner> {
  let lib: Win32;
  try {
    lib = await win32();
  } catch (error) {
    if (!warned) mainLog.warn("agentes", withReason("não consegui conferir o dono dos canais locais (koffi)", error));
    warned = true;
    return "mine";
  }
  return lib.owner(path);
}
