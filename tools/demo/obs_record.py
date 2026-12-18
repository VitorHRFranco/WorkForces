#!/usr/bin/env python3
"""Liga e desliga a gravação do OBS para a sessão de demonstração (packages/e2e/demo/session.capture.ts).

Uso: python tools/demo/obs_record.py start "<título da janela>" | stop | restore

- start: guarda o perfil e a coleção de cenas que estavam ativos, troca para os "WorkForces demo" (cria se faltar), com uma
  única fonte de captura da janela pedida (nunca a tela inteira), 1920×1080 a 30 fps, e começa a gravar.
- stop: para a gravação e imprime o caminho do vídeo.
- restore: volta o perfil e a coleção que estavam ativos (o session.capture.ts chama no fim, também quando falha).

Precisa do servidor WebSocket do OBS ligado (Ferramentas → Configurações do servidor WebSocket) e de `pip install
obsws-python`. A senha é lida da configuração do próprio OBS e nunca é impressa.
"""
import json
import os
import sys
import time
import tempfile

import obsws_python as obs

NAME = "WorkForces demo"
SCENE = "demo"
SOURCE = "app"
STATE = os.path.join(os.environ.get("WF_DEMO_DIR") or os.path.join(tempfile.gettempdir(), "wf-demo"), "obs-state.json")


def client():
    config = os.path.join(os.environ["APPDATA"], "obs-studio", "plugin_config", "obs-websocket", "config.json")
    with open(config, encoding="utf-8") as file:
        settings = json.load(file)
    return obs.ReqClient(host="127.0.0.1", port=settings.get("server_port", 4455), password=settings.get("server_password", ""), timeout=10)


def start(title):
    c = client()
    if c.get_record_status().output_active:
        sys.exit("o OBS já está gravando: não mexo em nada")
    profile = c.get_profile_list().current_profile_name
    collection = c.get_scene_collection_list().current_scene_collection_name
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    if not os.path.exists(STATE):  # um start repetido não perde o que era do usuário
        with open(STATE, "w", encoding="utf-8") as file:
            json.dump({"profile": profile, "collection": collection}, file)

    if NAME not in c.get_profile_list().profiles:
        c.create_profile(NAME)
    else:
        c.set_current_profile(NAME)
    c.set_video_settings(numerator=30, denominator=1, base_width=1920, base_height=1080, out_width=1920, out_height=1080)
    c.set_record_directory(os.path.dirname(STATE))

    if NAME not in c.get_scene_collection_list().scene_collections:
        c.create_scene_collection(NAME)
    else:
        c.set_current_scene_collection(NAME)
    scenes = [scene["sceneName"] for scene in c.get_scene_list().scenes]
    if SCENE not in scenes:
        c.create_scene(SCENE)
    c.set_current_program_scene(SCENE)
    # Só o som do app: o do PC (vídeos, outros programas) e o microfone ficam mudos nesta coleção, que é só da gravação.
    for entry in c.get_input_list().inputs:
        if entry["inputKind"] in ("wasapi_output_capture", "wasapi_input_capture", "wasapi_process_output_capture"):
            c.set_input_mute(entry["inputName"], True)
    # Captura de janela pelo título (o app da ana ganha um título próprio), com o som dela; o cursor não aparece.
    window = f"{title}:Chrome_WidgetWin_1:electron.exe"
    settings = {"window": window, "priority": 1, "method": 2, "cursor": False, "client_area": True, "capture_audio": True}
    inputs = [entry["inputName"] for entry in c.get_input_list().inputs]
    if SOURCE in inputs:
        c.set_input_settings(SOURCE, settings, True)
    else:
        c.create_input(SCENE, SOURCE, "window_capture", settings, True)
    # Trocar perfil, resolução e coleção reinicia o vídeo do OBS; gravar logo em seguida o derrubou (33.0.3). Espera
    # o vídeo assentar nas configurações novas antes de gravar.
    deadline = time.monotonic() + 15
    while True:
        time.sleep(3)
        video = c.get_video_settings()
        if (video.fps_numerator, video.output_width, video.output_height) == (30, 1920, 1080):
            break
        if time.monotonic() > deadline:
            sys.exit("o OBS não ficou em 1920x1080 a 30 fps: não gravo")
    c.start_record()
    # O arquivo só começa depois que a saída sobe, e isso pode levar segundos: espera ela andar e diz quantos ms o
    # vídeo já tem, para quem marca os cortes contar o tempo a partir do primeiro quadro de verdade.
    deadline = time.monotonic() + 30
    while True:
        status = c.get_record_status()
        if status.output_active and status.output_duration > 0:
            break
        if time.monotonic() > deadline:
            sys.exit("a gravação do OBS não começou")
        time.sleep(0.05)
    print(f"OBS gravando {status.output_duration}")


def stop():
    c = client()
    result = c.stop_record()
    print(result.output_path)


def restore():
    if not os.path.exists(STATE):
        return
    c = client()
    if c.get_record_status().output_active:
        c.stop_record()
    with open(STATE, encoding="utf-8") as file:
        state = json.load(file)
    c.set_current_scene_collection(state["collection"])
    c.set_current_profile(state["profile"])
    os.remove(STATE)
    print("OBS de volta ao perfil e à coleção de antes")


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "start" and len(sys.argv) > 2:
        start(sys.argv[2])
    elif command == "stop":
        stop()
    elif command == "restore":
        restore()
    else:
        sys.exit(__doc__)
