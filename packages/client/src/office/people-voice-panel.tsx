import type { VoiceState } from "@workforces/protocol";
import type { ComponentProps } from "preact";
import { useVoiceVersion, voiceMark } from "../voice";
import type { VoiceController } from "../voice/controller";
import { PeoplePanel } from "./people-panel";

/** "Quem está aqui" com a voz (#89): redesenha sozinho quando alguém começa ou para de falar, sem redesenhar a página. */
export function PeopleVoicePanel({
  voice,
  stateOf,
  meId,
  ...panel
}: Omit<ComponentProps<typeof PeoplePanel>, "voice"> & { voice: VoiceController | null; stateOf(id: number): VoiceState | undefined; meId: number }) {
  useVoiceVersion(voice);
  return (
    <PeoplePanel
      {...panel}
      voice={
        voice
          ? {
              markOf: (id) => voiceMark(stateOf(id), id === meId ? voice.talking : voice.isSpeaking(id)),
              isSilenced: (id) => voice.isSilenced(id),
              onSilence: (id) => voice.toggleSilence(id),
            }
          : undefined
      }
    />
  );
}
