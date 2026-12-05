import type { Appearance } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { Modal } from "../office/modal";
import { CustomizeScreen } from "./customize-screen";
import { randomAppearance } from "./options";
import { t } from "../i18n";

/** O "Personalizar" num modal, começando do personagem do perfil. `putOffice` manda ao escritório aberto (null fora dele). */
export function CustomizeModal({
  putOffice,
  onClose,
  fallback,
}: {
  putOffice: ((appearance: Appearance) => Promise<void>) | null;
  onClose(): void;
  /** Sem aparência salva, começa desta (a tela inicial passa a mesma do palco); sem ela, uma aleatória. */
  fallback?: Appearance;
}) {
  const [initial, setInitial] = useState<Appearance | null>(null);
  /** Salvando: o modal não fecha até o resultado chegar (o escritório tem no máximo 10 s). */
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    bridge.appearance.get().then(
      (appearance) => {
        if (alive) setInitial(appearance ?? fallback ?? randomAppearance());
      },
      () => {
        if (alive) setInitial(fallback ?? randomAppearance());
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Modal title={t("cz.title")} onClose={onClose} locked={busy} wide>
      {initial && <CustomizeScreen mode="edit" initial={initial} putOffice={putOffice} onDone={onClose} onBusyChange={setBusy} />}
    </Modal>
  );
}
