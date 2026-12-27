import libraries from "virtual:bibliotecas";
import { useState } from "preact/hooks";
import { Modal } from "../office/modal";
import creditsText from "../../../../assets/CREDITS.md?raw";
import { splitCredits, type Block, type Inline } from "./credits-md";
import { t } from "../i18n";

// O CREDITS.md entra no build como texto e é lido uma vez; o leitor devolve dados, e aqui eles viram nós (nunca innerHTML).
const { people, licenses } = splitCredits(creditsText);

function Inlines({ content }: { content: Inline[] }) {
  return (
    <>
      {content.map((part, index) => {
        switch (part.kind) {
          case "code":
            return <code key={index}>{part.text}</code>;
          case "strong":
            return <strong key={index}>{part.text}</strong>;
          case "link":
            // Só http(s) chega aqui (o leitor recusa o resto); o app abre no navegador (setWindowOpenHandler em main.ts).
            return (
              <a key={index} href={part.href} target="_blank" rel="noreferrer">
                {part.text}
              </a>
            );
          default:
            return part.text;
        }
      })}
    </>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "heading": {
      // O título da janela é o h2.
      const Tag = block.level === 2 ? "h3" : "h4";
      return (
        <Tag>
          <Inlines content={block.content} />
        </Tag>
      );
    }
    case "paragraph":
      return (
        <p>
          <Inlines content={block.content} />
        </p>
      );
    case "list":
      return (
        <ul class="creditos-nomes">
          {block.items.map((item, index) => (
            <li key={index}>
              <Inlines content={item} />
            </li>
          ))}
        </ul>
      );
  }
}

/** A licença de uma biblioteca só vai para a tela quando o "Ver a licença" abre: textos enormes (o do Electron) não travam a janela. */
function LicenseText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}>
      <summary>{t("credits.seeLicense")}</summary>
      {open && <pre>{text}</pre>}
    </details>
  );
}

/**
 * A janela "Créditos" (spec 13), como os de um jogo: os nomes embaixo de cada categoria e, recolhidas, as licenças: as do
 * CREDITS.md e a de cada biblioteca que vai no app.
 */
export function CreditsModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={t("credits.title")} onClose={onClose} wide>
      <div class="creditos">
        {people.map((block, index) => (
          <BlockView key={index} block={block} />
        ))}
        <details class="creditos-licencas">
          <summary>{t("credits.licenses")}</summary>
          {licenses.map((block, index) => (
            <BlockView key={index} block={block} />
          ))}
          <ul class="creditos-libs">
            {libraries.map((library) => (
              <li key={library.name}>
                <span>
                  <strong>{library.name}</strong> {library.version && `${library.version} `}· {library.license}
                </span>
                {library.text !== null && <LicenseText text={library.text} />}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </Modal>
  );
}
