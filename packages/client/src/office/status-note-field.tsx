import { STATUS_NOTE_MAX, StatusNote, normalizeStatusNote } from "@workforces/protocol";
import { useState } from "preact/hooks";
import { PostIt } from "../theme/postit";
import { t } from "../i18n";
import { Modal } from "./modal";

/**
 * O recado junto do status (#77): uma linha curta que fica até a pessoa apagar ou sair do escritório. Salvar vazio apaga.
 * As regras são as do servidor (`StatusNote`): o que ele recusaria nem sai daqui.
 */
export function StatusNoteField({ current, onSave, onClose }: { current: string | null; onSave(note: string | null): void; onClose(): void }) {
  const [text, setText] = useState(current ?? "");
  const note = normalizeStatusNote(text);
  const count = Array.from(text.trim()).length;
  // Duas razões diferentes, dois avisos: passar do tamanho (a contagem fica, em vermelho) ou um texto que não vale.
  const tooLong = count > STATUS_NOTE_MAX;
  const valid = note === null || StatusNote.safeParse(note).success;
  const badText = !valid && !tooLong;
  const save = () => {
    if (!valid) return;
    onSave(note);
    onClose();
  };
  return (
    <Modal title={t("office.note")} onClose={onClose}>
      <form
        class="status-note-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <input
          class="status-note-input"
          type="text"
          value={text}
          autoFocus
          aria-label={t("office.note")}
          aria-invalid={!valid}
          aria-describedby="status-note-count status-note-error"
          placeholder={t("office.notePlaceholder")}
          onInput={(event) => setText((event.target as HTMLInputElement).value)}
        />
        <p id="status-note-count" class={`status-note-count${tooLong ? " is-invalid" : ""}`}>
          {t("office.noteCount", { count, max: STATUS_NOTE_MAX })}
        </p>
        <p id="status-note-error" class="status-note-error error" role="alert">
          {tooLong ? t("office.noteTooLong", { max: STATUS_NOTE_MAX }) : badText ? t("office.noteInvalid") : ""}
        </p>
        <div class="customize-actions">
          {current !== null && (
            <PostIt
              paper="escuro-2"
              size="grande"
              class="cz-acao status-note-clear"
              label={t("office.noteClear")}
              hint={null}
              onClick={() => {
                onSave(null);
                onClose();
              }}
            >
              {t("office.noteClear")}
            </PostIt>
          )}
          <PostIt paper="amarelo" size="grande" class="cz-acao status-note-save" label={t("office.noteSave")} hint={null} aria-disabled={!valid} onClick={save}>
            {t("office.noteSave")}
          </PostIt>
        </div>
      </form>
    </Modal>
  );
}
