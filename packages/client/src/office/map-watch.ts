/**
 * A planta do escritório mudou com a página aberta (#126): o mapa só é lido quando a página abre, então ela recarrega, antes de
 * mandar a posição e a voz. No máximo uma recarga por marca: um mapa que continua diferente não vira um laço.
 */
export class MapWatch {
  /** A marca do mapa desta página, e a do servidor. */
  private page: string | null = null;
  private server: string | null = null;
  private reloading = false;

  constructor(private readonly deps: { reload(): void; /** A marca que já fez recarregar; sobrevive à recarga. */ tried(): string | null; setTried(mark: string | null): void }) {}

  /** O mapa desta página chegou. */
  loaded(mark: string): void {
    this.page = mark;
    this.check();
  }

  /** O que o servidor diz ao conectar; um antigo não diz nada. True: a página vai recarregar, e nada mais nela importa. */
  announced(mark: string | undefined): boolean {
    this.server = mark ?? null;
    return this.check();
  }

  private check(): boolean {
    if (this.reloading) return true;
    if (this.page === null || this.server === null) return false;
    if (this.page === this.server) this.deps.setTried(null);
    if (this.page === this.server || this.deps.tried() === this.server) return false;
    this.reloading = true;
    this.deps.setTried(this.server);
    this.deps.reload();
    return true;
  }
}
