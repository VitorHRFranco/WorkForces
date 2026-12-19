import type { ComponentChildren } from "preact";
import { useId, useRef } from "preact/hooks";
import { t } from "../i18n";
import { nextTab, SETTINGS_TABS, type SettingsTab } from "./pause-state";

const LABEL = { general: "prefs.tabGeneral", graphics: "prefs.tabGraphics", sounds: "prefs.tabSounds" } as const;

/** As abas das Configurações, no alto da folha: o Tab para só na escolhida, e as setas trocam de aba. */
export function SettingsTabs({ tab, onTab, children }: { tab: SettingsTab; onTab(next: SettingsTab): void; children: ComponentChildren }) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  return (
    <>
      <div
        class="pause-tabs"
        role="tablist"
        aria-label={t("prefs.tabs")}
        ref={list}
        onKeyDown={(event) => {
          const next = nextTab(tab, event.key);
          if (next === null) return;
          event.preventDefault();
          onTab(next);
          list.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
        }}
      >
        {SETTINGS_TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            class="pause-tab"
            id={`${id}-${name}`}
            data-tab={name}
            aria-selected={name === tab}
            aria-controls={`${id}-painel`}
            tabIndex={name === tab ? 0 : -1}
            onClick={() => onTab(name)}
          >
            {t(LABEL[name])}
          </button>
        ))}
      </div>
      {/* Cada aba tem a própria rolagem: começa sempre do alto. */}
      <div class="pause-panel" role="tabpanel" id={`${id}-painel`} aria-labelledby={`${id}-${tab}`} key={tab}>
        {children}
      </div>
    </>
  );
}
