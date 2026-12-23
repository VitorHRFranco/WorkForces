import { describe, expect, it } from "vitest";
import { defaultGateway, parseLinuxRoutes, parseWindowsRoutes, pickGateway } from "../src/host/gateway.js";

const WINDOWS = `===========================================================================
Tabela de rotas IPv4
===========================================================================
Rotas ativas:
Endereço de rede          Máscara   Ender. gateway       Interface   Custo
          0.0.0.0          0.0.0.0         10.8.0.1        10.8.0.2      5
          0.0.0.0          0.0.0.0    192.168.100.1   192.168.100.20     25
          0.0.0.0          0.0.0.0         On-link        10.9.0.2      1
===========================================================================
Rotas persistentes:
  Endereço de rede          Máscara   Ender. gateway      Custo
          0.0.0.0          0.0.0.0     172.16.0.1       1
`.replaceAll("\n", "\r\n");

const LINUX = `Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT
eth0\t00000000\t0164A8C0\t0003\t0\t0\t100\t00000000\t0\t0\t0
eth0\t0064A8C0\t00000000\t0001\t0\t0\t100\t00FFFFFF\t0\t0\t0
tun0\t00000000\t00000000\t0001\t0\t0\t50\t00000000\t0\t0\t0
`;

describe("o roteador da rota padrão (#51)", () => {
  it("lê o route print em qualquer idioma: só as rotas ativas com roteador", () => {
    expect(parseWindowsRoutes(WINDOWS)).toEqual([
      { gateway: "10.8.0.1", metric: 5 },
      { gateway: "192.168.100.1", metric: 25 },
    ]);
  });

  it("lê o /proc/net/route: o endereço vem com os bytes ao contrário", () => {
    expect(parseLinuxRoutes(LINUX)).toEqual([{ gateway: "192.168.100.1", metric: 100 }]);
  });

  it("o de menor métrica que está numa rede deste computador; sem nenhum, null", () => {
    const routes = parseWindowsRoutes(WINDOWS);
    expect(pickGateway(routes, () => true)).toBe("10.8.0.1");
    expect(pickGateway(routes, (host) => host.startsWith("192.168."))).toBe("192.168.100.1");
    expect(pickGateway(routes, () => false)).toBeNull();
  });

  it("no sistema de verdade, lê as rotas sem erro", async () => {
    const log: string[] = [];
    await defaultGateway({ isLocal: () => true, log: (m) => log.push(m) });
    expect(log).toEqual([]);
  });
});
