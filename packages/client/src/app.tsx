import type { Appearance } from "@workforces/protocol";
import { useEffect, useState } from "preact/hooks";
import { bridge } from "./bridge";
import { CustomizeScreen } from "./customize/customize-screen";
import { randomAppearance } from "./customize/options";
import { HostPage } from "./pages/host-page";
import { InOffice } from "./office/modal";
import { LauncherPage } from "./pages/launcher-page";
import { LoginPage } from "./pages/login-page";
import { OfficePage } from "./pages/office-page";
import { UpdateBanner } from "./pages/update-banner";
import { useLang } from "./i18n";
import { useGeneration, usePath } from "./router";

function Routes() {
  const path = usePath();
  const generation = useGeneration();
  if (path === "/login") return <LoginPage key={generation} />;
  if (path === "/office")
    return (
      <InOffice.Provider value={true}>
        <OfficePage key={generation} />
      </InOffice.Provider>
    );
  if (path === "/host") return <HostPage key={generation} />;
  return <LauncherPage key={generation} />;
}

/** A faixa de atualização fica fora das telas: quem a fecha ou troca de tela não a vê nascer de novo. */
export function App() {
  // Redesenha tudo quando o idioma muda (os componentes leem o texto com t()).
  useLang();
  return (
    <>
      <UpdateBanner />
      <Screens />
    </>
  );
}

/** Na primeira vez (perfil sem personagem), o "Personalizar" vem antes de qualquer tela; depois, a rota de antes. */
function Screens() {
  const [firstTime, setFirstTime] = useState<boolean | null>(null);
  const [initial, setInitial] = useState<{ appearance: Appearance; name: string }>(() => ({ appearance: randomAppearance(), name: "" }));

  useEffect(() => {
    // Sem personagem ou sem nome (#49: quem nunca entrou num escritório não tem de onde herdar um), o Personalizar vem antes.
    Promise.all([bridge.appearance.get(), bridge.name.get()]).then(
      ([appearance, name]) => {
        setInitial((current) => ({ appearance: appearance ?? current.appearance, name: name ?? "" }));
        setFirstTime(appearance === null || name === null);
      },
      (error: unknown) => {
        console.warn("não consegui ler o perfil", error);
        setFirstTime(false);
      },
    );
  }, []);

  if (firstTime === null) return null;
  if (firstTime) return <CustomizeScreen mode="first" initial={initial.appearance} initialName={initial.name} putOffice={null} onDone={() => setFirstTime(false)} />;
  return <Routes />;
}
