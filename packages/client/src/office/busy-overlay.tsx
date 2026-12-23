import { t } from "../i18n";
import { PostIt } from "../theme/postit";
import { Modal } from "./modal";

/**
 * O modo Ocupado (#106): uma camada sobre o escritório desfocado, só com o botão de voltar. Nem o Esc nem o clique fora a
 * fecham. `notice`: o aviso do escritório (reconectando, sessão encerrada), que atrás dela não se vê.
 */
export function BusyOverlay({ notice, onBack }: { notice: string | null; onBack(): void }) {
  return (
    <Modal title={t("busy.title")} look="ficha" locked onClose={() => {}}>
      <div class="busy-card">
        <p>{t("busy.body")}</p>
        {notice && <p role="status">{notice}</p>}
        <PostIt paper="verde" size="grande" class="cz-acao" label={t("busy.back")} onClick={onBack}>
          {t("busy.back")}
        </PostIt>
      </div>
    </Modal>
  );
}
