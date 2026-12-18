import type { Locator, Page } from "@playwright/test";

/** O tempo que o cursor desenhado leva até o alvo, e a espera antes do clique: dá para ver de onde vem cada mudança na tela. */
const GLIDE_MS = 420;
const SETTLE_MS = 160;

/** Desenha na página um cursor que segue o mouse do Playwright, deslizando, e mostra um círculo a cada clique. */
function drawCursor(glide: number): void {
  const install = () => {
    if (document.getElementById("wf-demo-cursor")) return;
    const style = document.createElement("style");
    style.textContent = `
      #wf-demo-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none; opacity: 0;
        transition: transform ${glide}ms cubic-bezier(.3,.7,.3,1), opacity .2s; will-change: transform; }
      #wf-demo-cursor svg { display: block; filter: drop-shadow(0 2px 3px rgba(0,0,0,.45)); }
      .wf-demo-ripple { position: fixed; z-index: 2147483646; pointer-events: none; width: 44px; height: 44px; margin: -22px 0 0 -22px;
        border-radius: 50%; border: 3px solid #ffd84a; animation: wf-demo-ripple .45s ease-out forwards; }
      @keyframes wf-demo-ripple { from { transform: scale(.3); opacity: 1 } to { transform: scale(1.2); opacity: 0 } }`;
    document.head.appendChild(style);
    const cursor = document.createElement("div");
    cursor.id = "wf-demo-cursor";
    cursor.innerHTML = `<svg width="26" height="32" viewBox="0 0 26 32"><path d="M2 2 L2 26 L8.5 20 L13 30 L17 28.3 L12.6 18.6 L21.5 18.6 Z"
      fill="#fff" stroke="#16181d" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
    document.body.appendChild(cursor);
    addEventListener("mousemove", (event) => {
      cursor.style.opacity = "1";
      cursor.style.transform = `translate(${event.clientX - 2}px, ${event.clientY - 2}px)`;
    }, true);
    addEventListener("mousedown", (event) => {
      const ripple = document.createElement("div");
      ripple.className = "wf-demo-ripple";
      ripple.style.left = `${event.clientX}px`;
      ripple.style.top = `${event.clientY}px`;
      document.body.appendChild(ripple);
      setTimeout(() => ripple.remove(), 500);
    }, true);
  };
  if (document.body) install();
  else addEventListener("DOMContentLoaded", install);
}

const patched = new WeakSet<Page>();

/**
 * Na janela gravada: o cursor aparece, e cada clique primeiro leva o mouse até o alvo, espera o cursor chegar e só então
 * clica. Só vale para esta página; as outras janelas clicam na hora, como antes.
 */
export async function showCursor(page: Page): Promise<void> {
  if (patched.has(page)) return;
  patched.add(page);
  await page.context().addInitScript(drawCursor, GLIDE_MS);
  await page.evaluate(drawCursor, GLIDE_MS);

  const locatorProto = Object.getPrototypeOf(page.locator("body")) as Locator & { __wfClick?: Locator["click"] };
  if (!locatorProto.__wfClick) {
    const original = locatorProto.click;
    locatorProto.__wfClick = original;
    locatorProto.click = async function (this: Locator, options?: Parameters<Locator["click"]>[0]) {
      if (patched.has(this.page())) {
        await this.hover({ timeout: options?.timeout, force: options?.force, position: options?.position });
        await this.page().waitForTimeout(GLIDE_MS + SETTLE_MS);
      }
      return original.call(this, options);
    };
  }

  const mouse = page.mouse;
  const click = mouse.click.bind(mouse);
  mouse.click = async (x, y, options) => {
    await mouse.move(x, y);
    await page.waitForTimeout(GLIDE_MS + SETTLE_MS);
    return click(x, y, options);
  };
}
