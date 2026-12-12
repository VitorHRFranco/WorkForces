import type { Appearance, DeskStyle, RobotStyle } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { bridge } from "../bridge";
import { Modal } from "../office/modal";
import { CustomizeScreen } from "./customize-screen";
import type { ProfileInput } from "./save";
import { randomAppearance } from "./options";
import { t } from "../i18n";

/** O "Personalizar" num modal, começando do personagem do perfil. `putOffice` manda ao escritório aberto (null fora dele). */
export function CustomizeModal({
  putOffice,
  officeName,
  onClose,
  fallback,
}: {
  putOffice: ((input: ProfileInput) => Promise<void>) | null;
  /** O nome da conta no escritório aberto (o aviso de nome ocupado diz que ele continua valendo ali). */
  officeName?: string;
  onClose(): void;
  /** Sem aparência salva, começa desta (a tela inicial passa a mesma do palco); sem ela, uma aleatória. */
  fallback?: Appearance;
}) {
  const [initial, setInitial] = useState<{ appearance: Appearance; name: string; deskStyle: DeskStyle | null; robotStyle: RobotStyle | null } | null>(null);
  /** Salvando: o modal não fecha até o resultado chegar (o escritório tem no máximo 10 s). */
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const appearance = bridge.appearance.get().catch(() => null);
    const name = bridge.name.get().catch(() => null);
    const deskStyle = bridge.deskStyle.get().catch(() => null);
    const robotStyle = bridge.robotStyle.get().catch(() => null);
    void Promise.all([appearance, name, deskStyle, robotStyle]).then(([saved, savedName, savedDesk, savedRobot]) => {
      if (alive) setInitial({ appearance: saved ?? fallback ?? randomAppearance(), name: savedName ?? "", deskStyle: savedDesk, robotStyle: savedRobot });
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Modal title={t("cz.title")} onClose={onClose} locked={busy} wide>
      {initial && (
        <CustomizeScreen
          mode="edit"
          initial={initial.appearance}
          initialDeskStyle={initial.deskStyle}
          initialRobotStyle={initial.robotStyle}
          initialName={initial.name}
          officeName={officeName}
          putOffice={putOffice}
          onDone={onClose}
          onBusyChange={setBusy}
        />
      )}
    </Modal>
  );
}
