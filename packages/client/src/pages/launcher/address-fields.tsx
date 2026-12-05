import { ipFieldValue } from "../../address";
import { t } from "../../i18n";

/**
 * O endereço de um escritório em dois campos (#40): IP (ou nome) e Porta, que já vem com 4600. Colar `x:porta` ou um endereço
 * com `https://` no IP, ou sair do campo com a porta digitada nele, separa os dois.
 */
export function AddressFields(props: { ip: string; port: string; onIp: (value: string) => void; onPort: (value: string) => void }) {
  const take = (value: string, how: "type" | "paste" | "blur") => {
    const next = ipFieldValue(value, how);
    props.onIp(next.ip);
    if (next.port !== null) props.onPort(next.port);
  };
  return (
    <div class="address-fields">
      <label>
        {t("launcher.ip")}
        <input
          value={props.ip}
          onInput={(e) => take(e.currentTarget.value, "type")}
          onPaste={(e) => {
            const text = e.clipboardData?.getData("text") ?? "";
            if (text === "") return;
            e.preventDefault();
            take(text, "paste");
          }}
          onBlur={(e) => take(e.currentTarget.value, "blur")}
          autocapitalize="none"
          spellcheck={false}
          required
        />
      </label>
      <label>
        {t("launcher.port")}
        <input value={props.port} onInput={(e) => props.onPort(e.currentTarget.value.replace(/[^0-9]/g, ""))} inputMode="numeric" maxLength={5} />
      </label>
    </div>
  );
}
