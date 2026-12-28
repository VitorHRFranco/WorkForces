import type { UpdateStatus } from "@workforces/protocol";
import { t } from "../i18n";

/** O que a barra de versão nova mostra (#167). */
export interface UpdateView {
  text: string;
  /** É um erro: o leitor de tela interrompe para dizer. */
  alert: boolean;
  /** O texto do botão; null: sem botão. */
  action: string | null;
  /** Quanto da linha do download está cheio, de 0 a 100; null: sem linha. */
  percent: number | null;
  /** Tem o X. Só não tem enquanto o app fecha para instalar. */
  closable: boolean;
}

/** `hostOn`: o escritório deste computador está ligado, e o "Atualizar" vai desligá-lo por um instante. */
export function updateView({ version, step, percent }: UpdateStatus, hostOn: boolean): UpdateView {
  const quiet = { alert: false, action: null, percent: null, closable: true };
  switch (step) {
    case "downloading":
      return { ...quiet, text: t("update.downloading", { version }), percent };
    case "ready":
      return { ...quiet, text: `${t("update.ready", { version })}${hostOn ? ` ${t("update.hostOn")}` : ""}`, action: t("update.restart") };
    case "restarting":
      return { ...quiet, text: t("update.restarting", { version }), closable: false };
    case "downloadFailed":
      return { ...quiet, text: t("update.downloadFailed", { version }), alert: true, action: t("common.tryAgain") };
    case "restartFailed":
      return { ...quiet, text: t("update.failed"), alert: true };
  }
}
