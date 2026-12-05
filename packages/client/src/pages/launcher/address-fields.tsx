import { splitAddress } from "../../address";
import { t } from "../../i18n";

/**
 * O endereço de um escritório em dois campos (#40): IP (ou nome) e Porta, que já vem com 4600. Colar `x:porta` ou um endereço
 * com `https://` no IP separa os dois.
 */
export function AddressFields(props: { ip: string; port: string; onIp: (value: string) => void; onPort: (value: string) => void }) {
  const takeIp = (value: string) => {
    if (!value.includes(":") && !value.includes("/")) {
      props.onIp(value);
      return;
    }
    const parts = splitAddress(value);
    props.onIp(parts.ip);
    if (parts.port !== "") props.onPort(parts.port);
  };
  return (
    <div class="address-fields">
      <label>
        {t("launcher.ip")}
        <input value={props.ip} onInput={(e) => takeIp(e.currentTarget.value)} autocapitalize="none" spellcheck={false} required />
      </label>
      <label>
        {t("launcher.port")}
        <input value={props.port} onInput={(e) => props.onPort(e.currentTarget.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={5} />
      </label>
    </div>
  );
}
