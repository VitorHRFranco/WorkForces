import libraries from "virtual:bibliotecas";
import { useState } from "preact/hooks";
import { Modal } from "../office/modal";
import creditsText from "../../../../assets/CREDITS.md?raw";
import { parseCredits, type Block, type Inline } from "./credits-md";
import { t } from "../i18n";

// O CREDITS.md entra no build como texto e é lido uma vez; o leitor devolve dados, e aqui eles viram nós (nunca innerHTML).
const blocks = parseCredits(creditsText);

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
      // O título do modal é o h2: os títulos do arquivo descem um nível.
      const Tag = block.level === 1 ? "h3" : block.level === 2 ? "h4" : "h5";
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
        <ul>
          {block.items.map((item, index) => (
            <li key={index}>
              <Inlines content={item} />
            </li>
          ))}
        </ul>
      );
    case "table":
      return (
        <div class="creditos-tabela">
          <table>
            <thead>
              <tr>
                {block.header.map((cell, index) => (
                  <th key={index}>
                    <Inlines content={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>
                      <Inlines content={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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

/** A janela "Créditos" (spec 13): o CREDITS.md inteiro e as bibliotecas que vão no app, cada uma com a sua licença. */
export function CreditsModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={t("credits.title")} onClose={onClose} wide>
      <div class="creditos">
        {blocks.map((block, index) => (
          <BlockView key={index} block={block} />
        ))}
        <h4>{t("credits.libraries")}</h4>
        <ul class="creditos-libs">
          {libraries.map((library) => (
            <li key={library.name}>
              <span>
                <strong>{library.name}</strong> {library.version} · {library.license}
              </span>
              {library.text !== null && <LicenseText text={library.text} />}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
