import { describe, expect, it } from "vitest";
import { suggestedAddress, type HostAddressInfo } from "../src/index.js";

const lan: HostAddressInfo = { address: "192.168.0.10", label: "Wi-Fi · 192.168.0.10", kind: "lan" };
const vpn: HostAddressInfo = { address: "25.1.2.3", label: "Hamachi · 25.1.2.3", kind: "vpn" };

describe("suggestedAddress", () => {
  it("a rede local antes da VPN; só VPN, a primeira; nenhuma, null", () => {
    expect(suggestedAddress([vpn, lan])).toEqual(lan);
    expect(suggestedAddress([vpn])).toEqual(vpn);
    expect(suggestedAddress([])).toBeNull();
  });
});
